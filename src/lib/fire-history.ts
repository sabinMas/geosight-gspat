import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { isInUsTerritory } from "@/lib/us-territory";
import { Coordinates, FireHistorySummary, FireSeasonYear, PastFire } from "@/types";

/**
 * Past wildfires from the mapped fire outlines that the National Interagency
 * Fire Center publishes. Free, no key, United States only.
 *
 * NASA FIRMS used to fill this card, but it answers at most 10 days at a time
 * and the card asked for a year, so no year ever loaded.
 *
 * Three layers are needed, because no single one is complete:
 * - the all-years layer is good through 2019, then nearly empty (it holds 43,000
 *   acres for 2020, against about 10 million burned)
 * - the 2020s layer holds the reviewed outlines for 2020 to 2024
 * - the live layer (WFIGS) has everything since, updated through the day
 */
const NIFC = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services";
const ALL_YEARS_URL = `${NIFC}/InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0/query`;
const RECENT_URL = `${NIFC}/InterAgencyFirePerimeterHistory_2020s_Read_Only/FeatureServer/0/query`;
const LIVE_URL = `${NIFC}/WFIGS_Interagency_Perimeters/FeatureServer/0/query`;
const ALL_YEARS_LAST = 2019;
const RECENT_LAST = 2024;

export const FIRE_HISTORY_RADIUS_MILES = 15;
export const FIRE_HISTORY_MIN_ACRES = 10;
const RADIUS_METERS = Math.round(FIRE_HISTORY_RADIUS_MILES * 1609.344);
/** A year stands out when it is well above the area's own average and not tiny. */
const HOT_YEAR_MIN_ACRES = 1_000;

type ArcGisReply = {
  error?: { message?: string };
  exceededTransferLimit?: boolean;
  features?: Array<{ attributes?: Record<string, unknown> }>;
};

/** Most names are typed in capitals ("CAMP"); leave mixed-case ones alone. */
function fireName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) return "Unnamed fire";
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s\-/(])\p{L}/gu, (match) => match.toUpperCase());
}

function rowsOf(reply: ArcGisReply): Array<Record<string, unknown>> {
  // ArcGIS reports a failed query with HTTP 200 and an error object, and flags a
  // cut-off list. Neither may be counted as the full answer.
  if (reply.error || !Array.isArray(reply.features) || reply.exceededTransferLimit) {
    throw new Error(reply.error?.message ?? "Incomplete answer from the fire outline service.");
  }
  return reply.features.map((feature) => feature.attributes ?? {});
}

/** Keeps one entry per fire: the same fire is often mapped by more than one agency. */
function dedupeByName(fires: PastFire[]): PastFire[] {
  const byKey = new Map<string, PastFire>();
  for (const fire of fires) {
    const key = `${fire.year}|${fire.name.toLowerCase()}`;
    const seen = byKey.get(key);
    if (!seen || fire.acres > seen.acres) byKey.set(key, fire);
  }
  return [...byKey.values()];
}

export function parseHistoryFires(reply: ArcGisReply): PastFire[] {
  const fires: PastFire[] = [];
  for (const row of rowsOf(reply)) {
    const year = Number(row.FIRE_YEAR_INT);
    const acres = Number(row.acres);
    if (!Number.isFinite(year) || !(acres >= FIRE_HISTORY_MIN_ACRES)) continue;
    fires.push({ name: fireName(row.INCIDENT), year, acres: Math.round(acres) });
  }
  return dedupeByName(fires);
}

export function parseLiveFires(reply: ArcGisReply): PastFire[] {
  const byId = new Map<string, PastFire>();
  rowsOf(reply).forEach((row, index) => {
    // The reported size wins over the drawn outline, which is sometimes wrong
    // by thousands of times in this unreviewed layer.
    const acres = Number(row.attr_IncidentSize ?? row.poly_GISAcres ?? NaN);
    const discovered = Number(row.attr_FireDiscoveryDateTime ?? NaN);
    const id = typeof row.attr_UniqueFireIdentifier === "string" ? row.attr_UniqueFireIdentifier : "";
    // Ids start with the fire's year in local time: "2025-CALFD-000738".
    const year = /^\d{4}-/.test(id) ? Number(id.slice(0, 4)) : new Date(discovered).getUTCFullYear();
    if (!Number.isFinite(year) || !(acres >= FIRE_HISTORY_MIN_ACRES)) return;
    const fire = {
      name: fireName(row.attr_IncidentName ?? row.poly_IncidentName),
      year,
      acres: Math.round(acres),
    };
    const key = id || `row-${index}`;
    const seen = byId.get(key);
    if (!seen || fire.acres > seen.acres) byId.set(key, fire);
  });
  return [...byId.values()];
}

function nearPoint({ lat, lng }: Coordinates): Record<string, string> {
  return {
    geometry: `${lng.toFixed(5)},${lat.toFixed(5)}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    distance: String(RADIUS_METERS),
    units: "esriSRUnit_Meter",
    spatialRel: "esriSpatialRelIntersects",
    returnGeometry: "false",
    f: "json",
  };
}

async function query(url: string, params: Record<string, string>): Promise<ArcGisReply> {
  const response = await fetchWithTimeout(
    `${url}?${new URLSearchParams(params).toString()}`,
    { headers: { Accept: "application/json" }, cache: "no-store" },
    EXTERNAL_TIMEOUTS.standard,
  );
  if (!response.ok) {
    throw new Error(`Fire outline service answered HTTP ${response.status}.`);
  }
  return (await response.json()) as ArcGisReply;
}

async function fetchHistoryLayer(url: string, coords: Coordinates, from: number, to: number) {
  return parseHistoryFires(
    await query(url, {
      ...nearPoint(coords),
      where:
        `FIRE_YEAR_INT BETWEEN ${from} AND ${to} AND GIS_ACRES >= ${FIRE_HISTORY_MIN_ACRES} ` +
        `AND (FEATURE_CA IS NULL OR FEATURE_CA NOT LIKE '%Prescribed%')`,
      groupByFieldsForStatistics: "FIRE_YEAR_INT,INCIDENT",
      outStatistics: JSON.stringify([
        { statisticType: "max", onStatisticField: "GIS_ACRES", outStatisticFieldName: "acres" },
      ]),
    }),
  );
}

async function fetchLiveLayer(coords: Coordinates, from: number) {
  return parseLiveFires(
    await query(LIVE_URL, {
      ...nearPoint(coords),
      // A fixed date, as NIFC asks: relative ones ("last 30 days") strain the service.
      where:
        `attr_IncidentTypeCategory = 'WF' AND attr_FireDiscoveryDateTime >= TIMESTAMP '${from}-01-01 00:00:00' ` +
        `AND (attr_IncidentSize >= ${FIRE_HISTORY_MIN_ACRES} OR (attr_IncidentSize IS NULL AND poly_GISAcres >= ${FIRE_HISTORY_MIN_ACRES}))`,
      outFields:
        "poly_IncidentName,poly_GISAcres,attr_IncidentName,attr_IncidentSize,attr_FireDiscoveryDateTime,attr_UniqueFireIdentifier",
    }),
  );
}

export async function fetchFireHistory(
  coords: Coordinates,
  yearsBack = 10,
  now: Date = new Date(),
): Promise<FireHistorySummary> {
  const lastYear = now.getUTCFullYear();
  const firstYear = lastYear - yearsBack + 1;
  const base = {
    yearsSearched: yearsBack,
    firstYear,
    lastYear,
    radiusMiles: FIRE_HISTORY_RADIUS_MILES,
    minAcres: FIRE_HISTORY_MIN_ACRES,
  };

  if (!isInUsTerritory(coords.lat, coords.lng)) {
    return {
      ...base,
      byYear: [],
      hotYears: [],
      largestFires: [],
      totalFires: 0,
      status: "not_covered",
      unavailableYears: [],
    };
  }

  const layers = [
    {
      from: firstYear,
      to: Math.min(ALL_YEARS_LAST, lastYear),
      load: (from: number, to: number) => fetchHistoryLayer(ALL_YEARS_URL, coords, from, to),
    },
    {
      from: Math.max(ALL_YEARS_LAST + 1, firstYear),
      to: Math.min(RECENT_LAST, lastYear),
      load: (from: number, to: number) => fetchHistoryLayer(RECENT_URL, coords, from, to),
    },
    {
      from: Math.max(RECENT_LAST + 1, firstYear),
      to: lastYear,
      load: (from: number) => fetchLiveLayer(coords, from),
    },
  ].filter((layer) => layer.from <= layer.to);

  const results = await Promise.allSettled(layers.map((layer) => layer.load(layer.from, layer.to)));

  const fires: PastFire[] = [];
  const byYear: FireSeasonYear[] = [];
  const unavailableYears: number[] = [];

  results.forEach((result, index) => {
    const { from, to } = layers[index];
    if (result.status === "rejected") {
      console.warn(`[fire-history] ${from} to ${to} failed: ${String(result.reason)}`);
    }
    for (let year = from; year <= to; year += 1) {
      if (result.status === "rejected") {
        unavailableYears.push(year);
        byYear.push({ year, fireCount: null, acres: null });
        continue;
      }
      const inYear = result.value.filter((fire) => fire.year === year);
      fires.push(...inYear);
      byYear.push({
        year,
        fireCount: inYear.length,
        acres: inYear.reduce((sum, fire) => sum + fire.acres, 0),
      });
    }
  });

  const answered = byYear.filter((entry) => entry.acres !== null);
  const averageAcres =
    answered.reduce((sum, entry) => sum + (entry.acres ?? 0), 0) / Math.max(answered.length, 1);

  return {
    ...base,
    byYear,
    hotYears: answered
      .filter((entry) => (entry.acres ?? 0) >= HOT_YEAR_MIN_ACRES && (entry.acres ?? 0) > averageAcres * 1.5)
      .map((entry) => entry.year),
    largestFires: [...fires].sort((a, b) => b.acres - a.acres).slice(0, 3),
    totalFires: fires.length,
    status:
      unavailableYears.length === 0
        ? "ok"
        : unavailableYears.length === byYear.length
          ? "unavailable"
          : "partial",
    unavailableYears,
  };
}
