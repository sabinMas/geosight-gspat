"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { ExternalRequestTimeoutError, fetchWithTimeout } from "@/lib/network";
import { calculateProfileScore } from "@/lib/scoring";
import { DEFAULT_GLOBE_VIEW } from "@/lib/starter-regions";
import { describeSavedAge, findSavedBrief, roundCoordinate, saveBrief } from "@/lib/offline-briefs";
import { fetchFieldAccess, mergeFieldAccess, needsFieldAccess } from "@/lib/field-access";
import { fetchDeviceWeather, mergeDeviceWeather, needsDeviceWeather } from "@/lib/weather-fallback";
import { useFreshAlerts } from "@/hooks/useFreshAlerts";
import { needsFreshAlerts, withLatestAlerts } from "@/lib/fresh-alerts";
import { withFreshWeather } from "@/lib/weather-freshness";
import {
  fetchLidarTerrain,
  mergeLidarTerrain,
  needsLidarTerrain,
  type LidarCheck,
} from "@/lib/lidar-terrain";
import { fetchLandStatus, mergeLandStatus, needsLandStatus, type LandCheck } from "@/lib/land-status";
import { isInOrNearUs } from "@/lib/us-territory";
import { Coordinates, GeodataResult, MissionProfile, SiteScore } from "@/types";

const GEODATA_REQUEST_TIMEOUT_MS = 18_000;
const GEODATA_CACHE_TTL_MS = 2 * 60 * 1000;
export const GEODATA_RATE_LIMIT_MESSAGE =
  "Analysis rate limited — please wait a moment and try again.";

type GeodataCacheEntry = {
  data: GeodataResult;
  cachedAt: number;
};

const geodataCache = new Map<string, GeodataCacheEntry>();
const geodataRequests = new Map<string, Promise<GeodataResult>>();

function readCachedGeodata(requestKey: string) {
  const cached = geodataCache.get(requestKey);
  if (!cached) {
    return null;
  }

  if (Date.now() - cached.cachedAt > GEODATA_CACHE_TTL_MS) {
    return null;
  }

  return cached.data;
}

function buildGeodataErrorMessage(error: unknown) {
  if (error instanceof ExternalRequestTimeoutError) {
    return "Live location data is taking longer than expected. GeoSight will keep working with partial context where possible.";
  }

  if (error instanceof Error && error.message === GEODATA_RATE_LIMIT_MESSAGE) {
    return GEODATA_RATE_LIMIT_MESSAGE;
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "GeoSight couldn't load this location right now.";
}

async function fetchGeodataForPoint(lat: number, lng: number, requestKey: string) {
  const cached = readCachedGeodata(requestKey);
  if (cached) {
    return cached;
  }

  const existingRequest = geodataRequests.get(requestKey);
  if (existingRequest) {
    return existingRequest;
  }

  const request = (async () => {
    const response = await fetchWithTimeout(
      `/api/geodata?lat=${roundCoordinate(lat)}&lng=${roundCoordinate(lng)}`,
      {},
      GEODATA_REQUEST_TIMEOUT_MS,
    );
    if (!response.ok) {
      if (response.status === 429) {
        throw new Error(GEODATA_RATE_LIMIT_MESSAGE);
      }

      throw new Error("GeoSight couldn't load this location right now.");
    }

    const data = withLatestAlerts(withFreshWeather((await response.json()) as GeodataResult), {
      lat: roundCoordinate(lat),
      lng: roundCoordinate(lng),
    });
    geodataCache.set(requestKey, {
      data,
      cachedAt: Date.now(),
    });
    // Keep a copy on the device for when the signal drops.
    saveBrief(lat, lng, data);
    return data;
  })();

  geodataRequests.set(requestKey, request);

  try {
    return await request;
  } finally {
    geodataRequests.delete(requestKey);
  }
}

export function useSiteAnalysis(coords: Coordinates, profile: MissionProfile, ready = true) {
  const [geodata, setGeodata] = useState<GeodataResult | null>(null);
  const [score, setScore] = useState<SiteScore | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedBriefAt, setSavedBriefAt] = useState<number | null>(null);
  // Re-run when the connection comes back so the brief refreshes by itself.
  const online = useOnlineStatus();
  const lastRequestKeyRef = useRef<string | null>(null);
  const fieldAccessTriedRef = useRef<string | null>(null);
  const weatherTriedRef = useRef<string | null>(null);
  const lidarTriedRef = useRef<string | null>(null);
  const landTriedRef = useRef<string | null>(null);
  const [fieldAccessFailedKey, setFieldAccessFailedKey] = useState<string | null>(null);
  // How the last LiDAR check without LiDAR ended, and for which spot.
  const [lidarMiss, setLidarMiss] = useState<{ key: string; status: "none" | "failed" } | null>(null);
  const [lidarAttempt, setLidarAttempt] = useState(0);
  const [landFailedKey, setLandFailedKey] = useState<string | null>(null);

  /**
   * A lookup ended empty. A slow one for the last spot must not overwrite this
   * spot's result; it is asked again if the person goes back there.
   */
  const settleMiss = useCallback(
    (triedRef: { current: string | null }, requestKey: string, record: () => void) => {
      if (lastRequestKeyRef.current === requestKey) record();
      else if (triedRef.current === requestKey) triedRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const isDefaultView =
      coords.lat === DEFAULT_GLOBE_VIEW.lat && coords.lng === DEFAULT_GLOBE_VIEW.lng;
    if (!ready && isDefaultView) {
      lastRequestKeyRef.current = null;
      setGeodata(null);
      setScore(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
    setSavedBriefAt(null);
    const isNewLocation = lastRequestKeyRef.current !== requestKey;
    const cachedGeodata = readCachedGeodata(requestKey);
    lastRequestKeyRef.current = requestKey;

    if (cachedGeodata) {
      setGeodata(cachedGeodata);
      setScore(null);
      setLoading(false);
      setError(null);
      return () => {
        controller.abort();
      };
    }

    if (isNewLocation && !cachedGeodata) {
      setGeodata(null);
      setScore(null);
    }
    // No connection: show the brief saved on this device instead of waiting
    // for a request that can't finish.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const saved = findSavedBrief(coords.lat, coords.lng);
      setLoading(false);
      if (saved) {
        setGeodata(withFreshWeather(saved.data));
        setSavedBriefAt(saved.savedAt);
        setError(`You're offline. Showing the brief saved ${describeSavedAge(saved.savedAt)}.`);
      } else {
        setError("You're offline and there's no saved brief for this spot yet. Briefs you open with signal are kept on this device.");
      }
      return () => {
        controller.abort();
      };
    }

    setLoading(true);
    setError(null);

    async function run() {
      try {
        const data = await fetchGeodataForPoint(coords.lat, coords.lng, requestKey);
        if (!controller.signal.aborted) {
          setGeodata(data);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          const staleGeodata = geodataCache.get(requestKey)?.data ?? null;
          const saved = staleGeodata ? null : findSavedBrief(coords.lat, coords.lng);
          if (staleGeodata) {
            setGeodata(staleGeodata);
            setError("Live refresh timed out. Showing a recent cached location snapshot.");
          } else if (saved) {
            setGeodata(withFreshWeather(saved.data));
            setSavedBriefAt(saved.savedAt);
            setError(
              `Couldn't reach live data. Showing the brief saved ${describeSavedAge(saved.savedAt)}.`,
            );
          } else {
            setError(buildGeodataErrorMessage(err));
          }
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void run();

    return () => {
      controller.abort();
    };
  }, [coords.lat, coords.lng, ready, online]);

  // Our servers often can't reach OpenStreetMap's Overpass service, so when the
  // brief comes back without roads, trails and water, look them up from this
  // device's own connection and fold them into the brief.
  useEffect(() => {
    if (!geodata || !online || savedBriefAt !== null || !needsFieldAccess(geodata)) {
      return;
    }
    const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
    if (fieldAccessTriedRef.current === requestKey || lastRequestKeyRef.current !== requestKey) {
      return;
    }
    fieldAccessTriedRef.current = requestKey;
    const lat = coords.lat;
    const lng = coords.lng;

    fetchFieldAccess({ lat, lng })
      .then((access) => {
        const cached = geodataCache.get(requestKey);
        if (cached) {
          const merged = mergeFieldAccess(cached.data, access);
          geodataCache.set(requestKey, { data: merged, cachedAt: cached.cachedAt });
          saveBrief(lat, lng, merged);
        }
        if (lastRequestKeyRef.current === requestKey) {
          setGeodata((current) => (current ? mergeFieldAccess(current, access) : current));
        }
      })
      .catch((err) => {
        console.warn("[field-access] lookup from this device failed:", err);
        settleMiss(fieldAccessTriedRef, requestKey, () => setFieldAccessFailedKey(requestKey));
      });
  }, [geodata, online, savedBriefAt, coords.lat, coords.lng, settleMiss]);

  // When the server came back without weather (usually Open-Meteo's per-address
  // limit), ask Open-Meteo from this device and fold the forecast into the brief.
  useEffect(() => {
    if (!geodata || !online || savedBriefAt !== null || !needsDeviceWeather(geodata)) {
      return;
    }
    const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
    if (weatherTriedRef.current === requestKey || lastRequestKeyRef.current !== requestKey) {
      return;
    }
    weatherTriedRef.current = requestKey;
    const lat = coords.lat;
    const lng = coords.lng;

    fetchDeviceWeather({ lat, lng })
      .then((snapshot) => {
        const cached = geodataCache.get(requestKey);
        if (cached) {
          const merged = mergeDeviceWeather(cached.data, snapshot);
          geodataCache.set(requestKey, { data: merged, cachedAt: cached.cachedAt });
          saveBrief(lat, lng, merged);
        }
        if (lastRequestKeyRef.current === requestKey) {
          setGeodata((current) => (current ? mergeDeviceWeather(current, snapshot) : current));
        }
      })
      .catch((err) => {
        console.warn("[weather] lookup from this device failed:", err);
      });
  }, [geodata, online, savedBriefAt, coords.lat, coords.lng]);

  // The USGS 3DEP image service only answers browsers, so read 1 m LiDAR
  // slope from this device and swap it in where 3DEP has LiDAR.
  useEffect(() => {
    if (!geodata || !online || savedBriefAt !== null || !needsLidarTerrain(geodata, { lat: coords.lat, lng: coords.lng })) {
      return;
    }
    const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
    if (lidarTriedRef.current === requestKey || lastRequestKeyRef.current !== requestKey) {
      return;
    }
    lidarTriedRef.current = requestKey;
    const lat = coords.lat;
    const lng = coords.lng;

    fetchLidarTerrain({ lat, lng })
      .then((result) => {
        if (result.status !== "lidar") {
          const status = result.status;
          settleMiss(lidarTriedRef, requestKey, () => setLidarMiss({ key: requestKey, status }));
          return;
        }
        const lidar = result.terrain;
        const cached = geodataCache.get(requestKey);
        if (cached) {
          const merged = mergeLidarTerrain(cached.data, lidar);
          geodataCache.set(requestKey, { data: merged, cachedAt: cached.cachedAt });
          saveBrief(lat, lng, merged);
        }
        if (lastRequestKeyRef.current === requestKey) {
          setGeodata((current) => (current ? mergeLidarTerrain(current, lidar) : current));
        }
      })
      .catch((err) => {
        console.warn("[lidar] slope from this device failed:", err);
        settleMiss(lidarTriedRef, requestKey, () => setLidarMiss({ key: requestKey, status: "failed" }));
      });
  }, [geodata, online, savedBriefAt, coords.lat, coords.lng, lidarAttempt, settleMiss]);

  /** Ask USGS again after a check that got no answer. */
  const retryLidarCheck = useCallback(() => {
    lidarTriedRef.current = null;
    setLidarMiss(null);
    setLidarAttempt((attempt) => attempt + 1);
  }, []);

  // A check that failed on a dropped signal starts over when the signal is back.
  const lidarFailed = lidarMiss?.status === "failed";
  useEffect(() => {
    if (!online && lidarFailed) retryLidarCheck();
  }, [online, lidarFailed, retryLidarCheck]);

  // PAD-US answers browsers directly, so check land status from this device
  // and keep it with the saved brief for when there's no signal.
  useEffect(() => {
    if (!geodata || !online || savedBriefAt !== null || !needsLandStatus(geodata, { lat: coords.lat, lng: coords.lng })) {
      return;
    }
    const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
    if (landTriedRef.current === requestKey || lastRequestKeyRef.current !== requestKey) {
      return;
    }
    landTriedRef.current = requestKey;
    const lat = coords.lat;
    const lng = coords.lng;

    fetchLandStatus({ lat, lng })
      .then((landStatus) => {
        const cached = geodataCache.get(requestKey);
        if (cached) {
          const merged = mergeLandStatus(cached.data, landStatus);
          geodataCache.set(requestKey, { data: merged, cachedAt: cached.cachedAt });
          saveBrief(lat, lng, merged);
        }
        if (lastRequestKeyRef.current === requestKey) {
          setGeodata((current) => (current ? mergeLandStatus(current, landStatus) : current));
        }
      })
      .catch((err) => {
        console.warn("[land-status] PAD-US lookup from this device failed:", err);
        settleMiss(landTriedRef, requestKey, () => setLandFailedKey(requestKey));
      });
  }, [geodata, online, savedBriefAt, coords.lat, coords.lng, settleMiss]);

  // The brief can be an hour old, so weather alerts are checked on their own.
  useFreshAlerts({
    lat: roundCoordinate(coords.lat),
    lng: roundCoordinate(coords.lng),
    enabled: online && savedBriefAt === null && needsFreshAlerts(geodata),
    apply: (change) => {
      const requestKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
      const cached = geodataCache.get(requestKey);
      if (cached) {
        const merged = change(cached.data);
        geodataCache.set(requestKey, { data: merged, cachedAt: cached.cachedAt });
        // Keep the brief's own age: only the alerts are newer.
        saveBrief(coords.lat, coords.lng, merged, undefined, cached.cachedAt);
      }
      if (lastRequestKeyRef.current === requestKey) {
        setGeodata((current) => (current ? change(current) : current));
      }
    },
  });

  useEffect(() => {
    if (!geodata) {
      setScore(null);
      return;
    }

    setScore(calculateProfileScore(geodata, profile));
  }, [geodata, profile]);

  const currentKey = `${roundCoordinate(coords.lat)}:${roundCoordinate(coords.lng)}`;
  const fieldAccessFailed = fieldAccessFailedKey === currentKey;

  let lidarCheck: LidarCheck = "unknown";
  if (geodata?.terrainDerivatives?.source === "usgs_3dep_lidar") {
    lidarCheck = "lidar";
  } else if (geodata && isInOrNearUs(coords.lat, coords.lng)) {
    if (lidarMiss?.key === currentKey) {
      lidarCheck = lidarMiss.status;
    } else if (online && savedBriefAt === null) {
      lidarCheck = "checking";
    }
  }

  let landCheck: LandCheck = "unknown";
  if (geodata && !isInOrNearUs(coords.lat, coords.lng)) {
    landCheck = "outside";
  } else if (geodata?.landStatus) {
    landCheck = "done";
  } else if (landFailedKey === currentKey) {
    landCheck = "failed";
  } else if (geodata && online && savedBriefAt === null) {
    landCheck = "checking";
  }

  return { geodata, score, loading, error, savedBriefAt, fieldAccessFailed, landCheck, lidarCheck, retryLidarCheck };
}
