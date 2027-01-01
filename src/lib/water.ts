import { calculateDistanceKm } from "@/lib/nearby-places";
import { fetchWithTimeout } from "@/lib/network";
import { parseUsgsNumber, USGS_WATER_API, usgsWaterHeaders } from "@/lib/usgs-water-api";
import { Coordinates, StreamGaugeResult } from "@/types";

const HALF_SPAN_DEGREES = 0.5;
const DEFAULT_RADIUS_KM = 50;
const DISCHARGE_PARAMETER_CODE = "00060";
/** Gauges that reported within this window are active. Retired ones keep their last reading forever. */
const ACTIVE_WINDOW = "P7D";
/** An older reading isn't the current flow, so the gauge is listed with its flow unknown. */
const CURRENT_READING_MS = 24 * 60 * 60 * 1000;
/** Far more than one box holds, so one page is always enough. */
const MAX_READINGS = 1_000;
/** Together these stay under the 7 s the geodata route gives the gauges. */
const READINGS_TIMEOUT_MS = 4_500;
const LOCATIONS_TIMEOUT_MS = 2_000;

type UsgsFeature<Properties> = {
  id?: string;
  geometry?: { coordinates?: number[] } | null;
  properties?: Properties | null;
};

export type UsgsReading = UsgsFeature<{
  monitoring_location_id?: string;
  time?: string;
  value?: string | null;
  unit_of_measure?: string;
}>;

export type UsgsLocation = UsgsFeature<{
  monitoring_location_name?: string | null;
  site_type_code?: string | null;
  drainage_area?: number | string | null;
}>;

async function fetchFeatures<Feature>(
  collection: string,
  params: Record<string, string>,
  revalidateSeconds: number,
  timeoutMs: number,
): Promise<Feature[]> {
  const url = new URL(`${USGS_WATER_API}/${collection}/items`);
  url.searchParams.set("f", "json");
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

  const response = await fetchWithTimeout(
    url,
    { headers: usgsWaterHeaders(), next: { revalidate: revalidateSeconds } },
    timeoutMs,
  );
  if (!response.ok) {
    throw new Error(`USGS ${collection} request failed (${response.status}).`);
  }
  const payload = (await response.json()) as { features?: Feature[] };
  if (!Array.isArray(payload.features)) {
    throw new Error(`USGS ${collection} answered without a feature list.`);
  }
  return payload.features;
}

function fetchReadings({ lat, lng }: Coordinates) {
  return fetchFeatures<UsgsReading>(
    "latest-continuous",
    {
      bbox: [
        lng - HALF_SPAN_DEGREES,
        lat - HALF_SPAN_DEGREES,
        lng + HALF_SPAN_DEGREES,
        lat + HALF_SPAN_DEGREES,
      ]
        .map((degrees) => degrees.toFixed(4))
        .join(","),
      parameter_code: DISCHARGE_PARAMETER_CODE,
      time: ACTIVE_WINDOW,
      limit: String(MAX_READINGS),
    },
    60 * 15,
    READINGS_TIMEOUT_MS,
  );
}

/** Names, site types and drainage areas. They rarely change, so they are kept for a day. */
async function fetchLocations(siteIds: string[]) {
  try {
    const features = await fetchFeatures<UsgsLocation>(
      "monitoring-locations",
      { id: [...siteIds].sort().join(","), limit: String(siteIds.length) },
      60 * 60 * 24,
      LOCATIONS_TIMEOUT_MS,
    );
    return new Map(features.map((feature) => [feature.id ?? "", feature]));
  } catch (error) {
    // The flows are still good without the names.
    console.warn(`[water] USGS gauge names failed: ${String(error)}`);
    return new Map<string, UsgsLocation>();
  }
}

type NearbyReading = { siteId: string; distanceKm: number; dischargeCfs: number | null; time: number };

/** One row per gauge inside the radius, nearest first, with its newest reading. */
export function pickNearbyReadings(
  readings: UsgsReading[],
  center: Coordinates,
  radiusKm: number = DEFAULT_RADIUS_KM,
  now: Date = new Date(),
): NearbyReading[] {
  const bySite = new Map<string, NearbyReading>();

  for (const { geometry, properties } of readings) {
    const siteId = properties?.monitoring_location_id?.trim();
    const [lng, lat] = geometry?.coordinates ?? [];
    if (!siteId || typeof lat !== "number" || typeof lng !== "number") continue;

    const distanceKm = Number(calculateDistanceKm(center, { lat, lng }).toFixed(1));
    if (!Number.isFinite(distanceKm) || distanceKm > radiusKm) continue;

    const parsedTime = Date.parse(properties?.time ?? "");
    const time = Number.isFinite(parsedTime) ? parsedTime : 0;
    const isCurrent = now.getTime() - time <= CURRENT_READING_MS;
    const dischargeCfs = isCurrent ? parseUsgsNumber(properties?.value) : null;

    // Some gauges have more than one flow sensor. Prefer one with a current value, then the newest.
    const previous = bySite.get(siteId);
    const better =
      !previous ||
      (previous.dischargeCfs === null && dischargeCfs !== null) ||
      ((previous.dischargeCfs === null) === (dischargeCfs === null) && time > previous.time);
    if (better) bySite.set(siteId, { siteId, distanceKm, dischargeCfs, time });
  }

  return [...bySite.values()].sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Active USGS stream gauges near a point. An empty list means USGS answered and
 * has none here; when USGS doesn't answer this throws, so the brief can say the
 * flow is unknown.
 */
export async function getNearbyStreamGauges(
  lat: number,
  lng: number,
  radiusKm: number = DEFAULT_RADIUS_KM,
): Promise<StreamGaugeResult[]> {
  const center = { lat, lng };
  const nearby = pickNearbyReadings(await fetchReadings(center), center, radiusKm);
  if (!nearby.length) return [];

  const locations = await fetchLocations(nearby.map((reading) => reading.siteId));

  return nearby.flatMap(({ siteId, distanceKm, dischargeCfs }): StreamGaugeResult[] => {
    const location = locations.get(siteId)?.properties;
    // Streams, canals, ditches and tidal streams (ST, ST-CA, ST-DCH, ST-TS); not springs or outfalls.
    if (location?.site_type_code && !location.site_type_code.startsWith("ST")) return [];

    const siteNumber = siteId.replace(/^[^-]+-/, "");
    return [
      {
        siteNumber,
        siteName: location?.monitoring_location_name?.trim() || `USGS gauge ${siteNumber}`,
        distanceKm,
        dischargeCfs,
        drainageAreaSqMi: parseUsgsNumber(location?.drainage_area),
      },
    ];
  });
}
