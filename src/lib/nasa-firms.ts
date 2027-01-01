import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { calculateDistanceKm } from "@/lib/nearby-places";
import { Coordinates } from "@/types";

export interface FireHazardSummary {
  /** Detections in the last ACTIVE_FIRE_DAYS days. Null means "couldn't find out", never "none". */
  activeFireCount7d: number | null;
  nearestFireKm: number | null;
  maxBrightnessTempK: number | null;
  dataSource: "MODIS" | "VIIRS" | null;
}

/**
 * The satellites GeoSight reads. Suomi NPP (VIIRS_SNPP_NRT) used to be the only
 * one, and NOAA ended its data for good on November 2, 2026. FIRMS still answers
 * for it with an empty table, which read as "no fires" everywhere on Earth.
 * Two satellites are asked so that losing one doesn't do that again.
 */
export const FIRMS_ACTIVE_SOURCES = ["VIIRS_NOAA21_NRT", "VIIRS_NOAA20_NRT"] as const;

export const ACTIVE_FIRE_DAYS = 5;

const NO_ANSWER: FireHazardSummary = {
  activeFireCount7d: null,
  nearestFireKm: null,
  maxBrightnessTempK: null,
  dataSource: null,
};

export function isFireHazardConfigured() {
  return Boolean(process.env.NASA_FIRMS_MAP_KEY);
}

function buildFirmsBoundingBox(coords: Coordinates) {
  const west = Math.max(coords.lng - 5, -180);
  const south = Math.max(coords.lat - 5, -90);
  const east = Math.min(coords.lng + 5, 180);
  const north = Math.min(coords.lat + 5, 90);
  return `${west},${south},${east},${north}`;
}

export interface ActiveFires {
  count: number;
  nearestKm: number | null;
  maxBrightnessK: number | null;
}

/**
 * Reads a FIRMS area CSV. Returns null when the body isn't one: FIRMS answers a
 * bad key or a rate limit with a line of text, sometimes with HTTP 200, and that
 * must not read as zero fires.
 */
export function parseActiveFires(csv: string, center: Coordinates): ActiveFires | null {
  const lines = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const columns = (lines[0] ?? "").toLowerCase().split(",");
  const latIndex = columns.indexOf("latitude");
  const lngIndex = columns.indexOf("longitude");
  if (latIndex < 0 || lngIndex < 0) return null;
  const brightIndex = columns.findIndex((name) => name.startsWith("bright"));

  let count = 0;
  let nearestKm: number | null = null;
  let maxBrightnessK: number | null = null;

  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const lat = Number(cells[latIndex] || NaN);
    const lng = Number(cells[lngIndex] || NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    count += 1;
    const distanceKm = calculateDistanceKm(center, { lat, lng });
    nearestKm = nearestKm === null ? distanceKm : Math.min(nearestKm, distanceKm);

    const brightness = Number(cells[brightIndex] || NaN);
    if (Number.isFinite(brightness)) {
      maxBrightnessK = maxBrightnessK === null ? brightness : Math.max(maxBrightnessK, brightness);
    }
  }

  return { count, nearestKm, maxBrightnessK };
}

/**
 * Combines what each satellite saw. They pass over the same fires about 50
 * minutes apart, so the counts are not added: the higher one is used, with the
 * nearest and hottest detection from either.
 */
export function combineActiveFires(answers: Array<ActiveFires | null>): ActiveFires | null {
  const answered = answers.filter((answer): answer is ActiveFires => answer !== null);
  if (answered.length === 0) return null;
  const nearest = answered.map((a) => a.nearestKm).filter((v): v is number => v !== null);
  const brightness = answered.map((a) => a.maxBrightnessK).filter((v): v is number => v !== null);
  return {
    count: Math.max(...answered.map((a) => a.count)),
    nearestKm: nearest.length > 0 ? Math.min(...nearest) : null,
    maxBrightnessK: brightness.length > 0 ? Math.max(...brightness) : null,
  };
}

async function fetchSource(
  apiKey: string,
  source: (typeof FIRMS_ACTIVE_SOURCES)[number],
  coords: Coordinates,
): Promise<ActiveFires | null> {
  try {
    const response = await fetchWithTimeout(
      `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${apiKey}/${source}/${buildFirmsBoundingBox(coords)}/${ACTIVE_FIRE_DAYS}`,
      {
        headers: { "User-Agent": "GeoSight/2.0 (+https://geosight-gspat.vercel.app)" },
        next: { revalidate: 60 * 60 * 3 },
      },
      EXTERNAL_TIMEOUTS.standard,
    );
    const fires = response.ok ? parseActiveFires(await response.text(), coords) : null;
    if (!fires) {
      // The URL holds the key, so only the satellite and the status are logged.
      console.warn(`[firms] ${source} gave no fire table (HTTP ${response.status})`);
    }
    return fires;
  } catch {
    console.warn(`[firms] ${source} did not answer`);
    return null;
  }
}

export async function fetchFireHazardSummary(coords: Coordinates): Promise<FireHazardSummary> {
  const apiKey = process.env.NASA_FIRMS_MAP_KEY;
  if (!apiKey) return NO_ANSWER;

  const fires = combineActiveFires(
    await Promise.all(FIRMS_ACTIVE_SOURCES.map((source) => fetchSource(apiKey, source, coords))),
  );
  if (!fires) return NO_ANSWER;

  return {
    activeFireCount7d: fires.count,
    nearestFireKm: fires.nearestKm === null ? null : Number(fires.nearestKm.toFixed(1)),
    maxBrightnessTempK:
      fires.maxBrightnessK === null ? null : Number(fires.maxBrightnessK.toFixed(1)),
    dataSource: "VIIRS",
  };
}

/**
 * Checks a FIRMS data-availability CSV (data_id,min_date,max_date) for a source
 * that has stopped. A retired satellite keeps answering with empty tables, so
 * "it replied" isn't enough to call it healthy.
 */
export function isFirmsSourceCurrent(csv: string, source: string, now: Date, maxAgeDays = 3) {
  const row = csv
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith(`${source},`));
  const dates = row?.match(/\d{4}-\d{2}-\d{2}/g);
  const newest = dates ? Date.parse(dates[dates.length - 1]) : NaN;
  if (!Number.isFinite(newest)) return false;
  return now.getTime() - newest <= (maxAgeDays + 1) * 24 * 60 * 60 * 1000;
}
