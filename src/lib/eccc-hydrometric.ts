import { calculateDistanceKm } from "@/lib/nearby-places";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { Coordinates, StreamGaugeResult } from "@/types";

/**
 * Real-time water level and discharge from Environment and Climate Change
 * Canada's hydrometric network (about 2,100 stations), via the keyless MSC
 * GeoMet OGC API. Returns the same shape as the USGS gauges so the stream
 * gauge card and field brief work unchanged.
 */
const ECCC_REALTIME_URL = "https://api.weather.gc.ca/collections/hydrometric-realtime/items";
const HALF_SPAN_DEGREES = 0.5;
const DEFAULT_RADIUS_KM = 50;
/** Readings come every 5 minutes; three hours is enough to find each station's latest. */
const LOOKBACK_HOURS = 3;
const CUBIC_METRES_TO_CUBIC_FEET = 35.3147;

type EcccFeature = {
  geometry?: { type?: string; coordinates?: [number, number] } | null;
  properties?: {
    STATION_NUMBER?: string;
    STATION_NAME?: string;
    DATETIME?: string;
    LEVEL?: number | null;
    DISCHARGE?: number | null;
  };
};

type EcccCollection = { features?: EcccFeature[] };

/**
 * A loose box around Canada, used only to decide whether asking ECCC is
 * worth it. Points near the border get both US and Canadian gauges.
 */
export function isNearCanada({ lat, lng }: Coordinates) {
  return lat >= 41.5 && lat <= 84 && lng >= -141.5 && lng <= -52;
}

function finiteOrNull(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Picks each station's newest reading and turns it into a gauge row. */
export function parseEcccGauges(
  payload: EcccCollection,
  center: Coordinates,
  radiusKm: number = DEFAULT_RADIUS_KM,
): StreamGaugeResult[] {
  const latest = new Map<string, { time: number; feature: EcccFeature }>();

  for (const feature of payload.features ?? []) {
    const stationNumber = feature.properties?.STATION_NUMBER?.trim();
    const coordinates = feature.geometry?.coordinates;
    if (!stationNumber || !Array.isArray(coordinates)) continue;
    const time = Date.parse(feature.properties?.DATETIME ?? "");
    const previous = latest.get(stationNumber);
    if (!previous || (Number.isFinite(time) && time > previous.time)) {
      latest.set(stationNumber, { time: Number.isFinite(time) ? time : 0, feature });
    }
  }

  const gauges: StreamGaugeResult[] = [];
  for (const [stationNumber, { feature }] of latest) {
    const [gaugeLng, gaugeLat] = feature.geometry?.coordinates ?? [];
    if (typeof gaugeLat !== "number" || typeof gaugeLng !== "number") continue;
    const siteName = feature.properties?.STATION_NAME?.trim();
    if (!siteName) continue;

    const distanceKm = Number(
      calculateDistanceKm(center, { lat: gaugeLat, lng: gaugeLng }).toFixed(1),
    );
    if (!Number.isFinite(distanceKm) || distanceKm > radiusKm) continue;

    const dischargeCms = finiteOrNull(feature.properties?.DISCHARGE);
    gauges.push({
      siteNumber: stationNumber,
      siteName: toTitleCase(siteName),
      distanceKm,
      dischargeCfs:
        dischargeCms === null ? null : Math.round(dischargeCms * CUBIC_METRES_TO_CUBIC_FEET * 10) / 10,
      drainageAreaSqMi: null,
    });
  }

  return gauges.sort((a, b) => a.distanceKm - b.distanceKm);
}

/** ECCC station names are upper case ("FRASER RIVER AT HOPE"). */
function toTitleCase(name: string) {
  if (name !== name.toUpperCase()) return name;
  const small = new Set(["AT", "NEAR", "ABOVE", "BELOW", "OF", "THE", "AND", "DE", "DU", "LA", "LE"]);
  return name
    .toLowerCase()
    .split(/(\s+)/)
    .map((word, index) =>
      index > 0 && small.has(word.toUpperCase())
        ? word
        : word.replace(/^\p{L}/u, (letter) => letter.toUpperCase()),
    )
    .join("");
}

function buildUrl(center: Coordinates, now: Date, withSort: boolean) {
  const url = new URL(ECCC_REALTIME_URL);
  url.searchParams.set(
    "bbox",
    [
      (center.lng - HALF_SPAN_DEGREES).toFixed(4),
      (center.lat - HALF_SPAN_DEGREES).toFixed(4),
      (center.lng + HALF_SPAN_DEGREES).toFixed(4),
      (center.lat + HALF_SPAN_DEGREES).toFixed(4),
    ].join(","),
  );
  const since = new Date(now.getTime() - LOOKBACK_HOURS * 60 * 60 * 1000);
  url.searchParams.set("datetime", `${since.toISOString().replace(/\.\d{3}Z$/, "Z")}/..`);
  url.searchParams.set("limit", "2000");
  url.searchParams.set("f", "json");
  if (withSort) url.searchParams.set("sortby", "-DATETIME");
  return url;
}

export async function getNearbyCanadianGauges(
  center: Coordinates,
  radiusKm: number = DEFAULT_RADIUS_KM,
  now: Date = new Date(),
): Promise<StreamGaugeResult[]> {
  // Ask newest-first; if the server rejects the sort, ask again without it.
  for (const withSort of [true, false]) {
    const response = await fetchWithTimeout(
      buildUrl(center, now, withSort),
      {
        headers: { Accept: "application/geo+json, application/json" },
        // Readings update every 5 minutes; the geodata route caches the brief anyway.
        cache: "no-store",
      },
      EXTERNAL_TIMEOUTS.fast,
    );
    if (response.status === 400 && withSort) continue;
    if (!response.ok) {
      throw new Error(`ECCC hydrometric request failed (${response.status}).`);
    }
    return parseEcccGauges((await response.json()) as EcccCollection, center, radiusKm);
  }
  return [];
}
