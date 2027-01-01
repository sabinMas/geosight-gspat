/**
 * The USGS Water Data API (api.waterdata.usgs.gov), which replaces
 * waterservices.usgs.gov. USGS slows the old service down from January 11, 2027
 * and turns it off on February 22, 2027.
 * https://waterdata.usgs.gov/blog/wdfn-waterservices-degradation
 *
 * It works without a key, with an hourly limit per IP address. Setting
 * USGS_WATER_API_KEY (free from USGS) raises that limit.
 */
export const USGS_WATER_API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections";

export function usgsWaterHeaders(): Record<string, string> {
  const key = process.env.USGS_WATER_API_KEY?.trim();
  return {
    Accept: "application/geo+json, application/json",
    ...(key ? { "X-Api-Key": key } : {}),
  };
}

/**
 * USGS sends readings as strings, and null when there is no reading. Anything
 * that isn't a number is null, never 0: Number("") is 0, which would read as a
 * dry river.
 */
export function parseUsgsNumber(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const parsed = Number(value);
  // -999999 was the old service's "no data" value.
  return Number.isFinite(parsed) && parsed > -999_999 ? parsed : null;
}
