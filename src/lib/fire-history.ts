import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { Coordinates, FireHistorySummary, FireSeasonYear } from "@/types";

function buildBbox(coords: Coordinates, radiusDeg = 1) {
  const west = Math.max(coords.lng - radiusDeg, -180).toFixed(4);
  const south = Math.max(coords.lat - radiusDeg, -90).toFixed(4);
  const east = Math.min(coords.lng + radiusDeg, 180).toFixed(4);
  const north = Math.min(coords.lat + radiusDeg, 90).toFixed(4);
  return `${west},${south},${east},${north}`;
}

/**
 * Parses a FIRMS area CSV. Returns null when the body isn't a FIRMS CSV at all:
 * FIRMS answers a bad key, a bad day range or a rate limit with a one-line text
 * message, sometimes with HTTP 200, and that must not read as "no fires".
 */
export function parseFireCsv(csv: string): { count: number; maxBrightness: number | null } | null {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const header = lines[0]?.toLowerCase() ?? "";
  if (!header.startsWith("latitude,")) {
    return null;
  }

  const columns = header.split(",");
  const brightnessIndex = columns.findIndex((name) => name.startsWith("bright"));

  let count = 0;
  let maxBrightness: number | null = null;

  for (const line of lines.slice(1)) {
    const cols = line.split(",");
    const brightness = Number(cols[brightnessIndex >= 0 ? brightnessIndex : 2]);
    count++;
    if (Number.isFinite(brightness) && brightness > 0) {
      maxBrightness =
        maxBrightness === null ? brightness : Math.max(maxBrightness, brightness);
    }
  }

  return { count, maxBrightness };
}

async function fetchYear(
  apiKey: string,
  bbox: string,
  year: number,
): Promise<{ count: number; maxBrightness: number | null } | null> {
  try {
    const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${apiKey}/VIIRS_SNPP_SP/${bbox}/365/${year}-01-01`;
    const response = await fetchWithTimeout(
      url,
      { headers: { "User-Agent": "GeoSight/2.0 (+https://geosight-gspat.vercel.app)" }, cache: "no-store" },
      EXTERNAL_TIMEOUTS.standard,
    );
    if (!response.ok) return null;
    return parseFireCsv(await response.text());
  } catch {
    return null;
  }
}

export async function fetchFireHistory(
  coords: Coordinates,
  yearsBack = 5,
): Promise<FireHistorySummary> {
  const apiKey = process.env.NASA_FIRMS_MAP_KEY;
  const bbox = buildBbox(coords);
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: yearsBack }, (_, index) => currentYear - yearsBack + index);

  // Years are independent, so ask for them together instead of one by one
  // (up to 10 calls at 12 s each used to run back to back).
  const results = apiKey
    ? await Promise.all(years.map((year) => fetchYear(apiKey, bbox, year)))
    : years.map(() => null);

  const byYear: FireSeasonYear[] = [];
  const unavailableYears: number[] = [];
  let totalDetections = 0;

  years.forEach((year, index) => {
    const result = results[index];
    if (!result) {
      unavailableYears.push(year);
      byYear.push({ year, detectionCount: 0, maxBrightnessK: null, gdacsAlerts: 0 });
      return;
    }
    byYear.push({
      year,
      detectionCount: result.count,
      maxBrightnessK: result.maxBrightness !== null ? Number(result.maxBrightness.toFixed(1)) : null,
      gdacsAlerts: 0,
    });
    totalDetections += result.count;
  });

  const answeredYears = byYear.filter((entry) => !unavailableYears.includes(entry.year));
  const avgDetections = totalDetections / Math.max(answeredYears.length, 1);
  const hotYears = answeredYears
    .filter((y) => y.detectionCount > 0 && y.detectionCount > avgDetections * 1.5)
    .map((y) => y.year);

  const status =
    unavailableYears.length === 0
      ? "ok"
      : unavailableYears.length === years.length
        ? "unavailable"
        : "partial";

  return { byYear, hotYears, totalDetections, yearsSearched: yearsBack, status, unavailableYears };
}
