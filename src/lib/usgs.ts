import {
  Coordinates,
  ElevationProfilePoint,
  ElevationProfileSummary,
} from "@/types";
import { buildElevationTransect } from "@/lib/geospatial";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { isInUsTerritory } from "@/lib/us-territory";

export function isLikelyUsCoordinate(coords: Coordinates) {
  return isInUsTerritory(coords.lat, coords.lng);
}

async function fetchElevationUsgs(coords: Coordinates) {
  const url = `https://epqs.nationalmap.gov/v1/json?x=${coords.lng}&y=${coords.lat}&units=Meters&wkid=4326&includeDate=false`;
  const response = await fetchWithTimeout(url, {
    next: { revalidate: 60 * 60 * 6 },
  }, EXTERNAL_TIMEOUTS.fast);

  if (!response.ok) {
    throw new Error("USGS elevation request failed.");
  }

  const data = (await response.json()) as { value?: number | string };
  // EPQS has sent the value both as a number and as a numeric string.
  const value = typeof data.value === "string" ? Number(data.value) : data.value;
  return toFiniteElevation(value);
}

/** Which elevation model answered a lookup. */
export type ElevationSource = "usgs-epqs" | "open-meteo-copernicus" | "opentopodata-srtm";

export const ELEVATION_SOURCE_LABELS: Record<ElevationSource, string> = {
  "usgs-epqs": "USGS National Map EPQS",
  "open-meteo-copernicus": "Open-Meteo Elevation (Copernicus DEM GLO-90)",
  "opentopodata-srtm": "OpenTopoData SRTM",
};

/** Open-Meteo takes up to 100 points per call; OpenTopoData's public API takes 100. */
const MAX_BATCH = 100;

function toFiniteElevation(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Elevation for many points in one request, from the Copernicus 90 m DEM via
 * Open-Meteo. Unlike SRTM it covers the whole globe, including Canada's north
 * above 60°N and southern Patagonia. Keyless.
 */
export async function fetchElevationsOpenMeteo(
  points: Coordinates[]
): Promise<Array<number | null>> {
  if (!points.length) return [];
  if (points.length > MAX_BATCH) {
    const head = await fetchElevationsOpenMeteo(points.slice(0, MAX_BATCH));
    const tail = await fetchElevationsOpenMeteo(points.slice(MAX_BATCH));
    return [...head, ...tail];
  }

  const latitude = points.map((point) => point.lat.toFixed(5)).join(",");
  const longitude = points.map((point) => point.lng.toFixed(5)).join(",");
  const response = await fetchWithTimeout(
    `https://api.open-meteo.com/v1/elevation?latitude=${latitude}&longitude=${longitude}`,
    { next: { revalidate: 60 * 60 * 24 * 7 } },
    EXTERNAL_TIMEOUTS.fast,
  );

  if (!response.ok) {
    throw new Error(`Open-Meteo elevation request failed (${response.status}).`);
  }

  const data = (await response.json()) as { elevation?: unknown[]; error?: boolean };
  if (data.error || !Array.isArray(data.elevation)) {
    throw new Error("Open-Meteo elevation returned no values.");
  }
  return points.map((_, index) => toFiniteElevation(data.elevation?.[index]));
}

/**
 * Elevation for many points in one OpenTopoData SRTM request. Its public API
 * allows about one call per second, so never fan this out point by point.
 */
export async function fetchElevationsOpenTopo(
  points: Coordinates[]
): Promise<Array<number | null>> {
  if (!points.length) return [];
  const locations = points
    .slice(0, MAX_BATCH)
    .map((point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`)
    .join("|");
  const response = await fetchWithTimeout(
    `https://api.opentopodata.org/v1/srtm90m?locations=${locations}`,
    { next: { revalidate: 60 * 60 * 6 } },
    EXTERNAL_TIMEOUTS.fast,
  );

  if (!response.ok) {
    throw new Error("OpenTopoData elevation request failed.");
  }

  const data = (await response.json()) as {
    results?: Array<{ elevation?: number | null }>;
  };
  return points.map((_, index) =>
    index < MAX_BATCH ? toFiniteElevation(data.results?.[index]?.elevation) : null,
  );
}

export async function fetchElevationOpenTopo(coords: Coordinates) {
  const [value] = await fetchElevationsOpenTopo([coords]);
  return value ?? null;
}

/**
 * Elevation for a list of points, filling gaps from the next source:
 * USGS EPQS (about 10 m) for US points, then one batched Open-Meteo call
 * (global 90 m), then one batched OpenTopoData SRTM call.
 */
export async function fetchElevationsWithSource(
  points: Coordinates[]
): Promise<Array<{ value: number | null; source: ElevationSource | null }>> {
  const results: Array<{ value: number | null; source: ElevationSource | null }> = points.map(
    () => ({ value: null, source: null }),
  );

  const usIndexes = points
    .map((point, index) => (isLikelyUsCoordinate(point) ? index : -1))
    .filter((index) => index >= 0);
  if (usIndexes.length) {
    const usgsValues = await Promise.all(
      usIndexes.map((index) => fetchElevationUsgs(points[index]).catch(() => null)),
    );
    usIndexes.forEach((pointIndex, i) => {
      const value = usgsValues[i];
      // EPQS answers -1000000 where it has no data (outside the US, offshore).
      if (value !== null && value > -11_000) {
        results[pointIndex] = { value, source: "usgs-epqs" };
      }
    });
  }

  const fallbacks: Array<[ElevationSource, typeof fetchElevationsOpenMeteo]> = [
    ["open-meteo-copernicus", fetchElevationsOpenMeteo],
    ["opentopodata-srtm", fetchElevationsOpenTopo],
  ];
  for (const [source, fetchBatch] of fallbacks) {
    const missing = results
      .map((result, index) => (result.value === null ? index : -1))
      .filter((index) => index >= 0);
    if (!missing.length) break;
    try {
      const values = await fetchBatch(missing.map((index) => points[index]));
      missing.forEach((pointIndex, i) => {
        const value = values[i];
        if (value !== null && value !== undefined) {
          results[pointIndex] = { value, source };
        }
      });
    } catch {
      // Try the next source.
    }
  }

  return results;
}

export async function fetchElevations(points: Coordinates[]) {
  return (await fetchElevationsWithSource(points)).map((result) => result.value);
}

export async function fetchElevationWithSource(coords: Coordinates) {
  const [result] = await fetchElevationsWithSource([coords]);
  return result ?? { value: null, source: null };
}

export async function fetchElevation(coords: Coordinates) {
  return (await fetchElevationWithSource(coords)).value;
}

function buildElevationSummary(profile: ElevationProfilePoint[]): ElevationProfileSummary {
  const values = profile
    .map((point) => point.elevation)
    .filter((value): value is number => typeof value === "number");

  if (!values.length) {
    return {
      lengthKm: profile.at(-1)?.distanceKm ?? 0,
      minElevation: null,
      maxElevation: null,
      elevationGain: null,
      elevationLoss: null,
    };
  }

  let gain = 0;
  let loss = 0;

  for (let index = 1; index < profile.length; index += 1) {
    const previous = profile[index - 1]?.elevation;
    const current = profile[index]?.elevation;

    if (typeof previous !== "number" || typeof current !== "number") {
      continue;
    }

    const delta = current - previous;
    if (delta > 0) {
      gain += delta;
    } else if (delta < 0) {
      loss += Math.abs(delta);
    }
  }

  return {
    lengthKm: profile.at(-1)?.distanceKm ?? 0,
    minElevation: Math.round(Math.min(...values)),
    maxElevation: Math.round(Math.max(...values)),
    elevationGain: Math.round(gain),
    elevationLoss: Math.round(loss),
  };
}

export async function fetchElevationProfile(
  center: Coordinates,
  options?: {
    lengthKm?: number;
    samples?: number;
    bearing?: number;
  },
) {
  const profile = buildElevationTransect(
    center,
    options?.lengthKm ?? 12,
    options?.samples ?? 9,
    options?.bearing ?? 90,
  );

  const elevations = await fetchElevations(profile.map((point) => point.coordinates)).catch(
    () => profile.map(() => null),
  );

  const resolvedProfile = profile.map((point, index) => ({
    ...point,
    elevation: elevations[index],
  }));

  return {
    profile: resolvedProfile,
    summary: buildElevationSummary(resolvedProfile),
  };
}
