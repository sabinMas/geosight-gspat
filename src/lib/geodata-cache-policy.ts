/**
 * Decides how long an assembled /api/geodata response may be cached.
 *
 * A response where the live sources answered can be cached for an hour.
 * A response where some of them timed out or failed should not be: caching
 * it would show every visitor to that spot the same holes for an hour, even
 * after the source recovers a minute later.
 */

export const FULL_CACHE_SECONDS = 60 * 60;
export const PARTIAL_CACHE_SECONDS = 10 * 60;
export const DEGRADED_CDN_SECONDS = 60;

export type GeodataCachePolicy = {
  /** Seconds to keep the result in Redis, or 0 to skip the Redis write. */
  redisTtlSeconds: number;
  /** Cache-Control header value for the CDN. */
  cacheControl: string;
  /** "full", "partial" or "degraded", sent back in a header for debugging. */
  level: "full" | "partial" | "degraded";
  /** Names of the core sources that failed, for the debug header. */
  failedSources: string[];
};

export type GeodataCacheInput = {
  /** True when the forecast came back with at least one day. */
  hasWeather: boolean;
  /**
   * Names of core sources whose fetch rejected or timed out
   * (for example "elevation", "infrastructure", "flood zone").
   */
  failedCoreSources: string[];
  /**
   * Names of lookups that were still running when the brief was sent. A complete
   * version is saved as soon as they finish, so this one is kept only until then.
   */
  lateSources?: string[];
};

export function decideGeodataCachePolicy({
  hasWeather,
  failedCoreSources,
  lateSources = [],
}: GeodataCacheInput): GeodataCachePolicy {
  const failedSources = Array.from(new Set(failedCoreSources)).sort();
  if (!hasWeather) failedSources.unshift("weather");

  const degraded = !hasWeather || failedSources.length >= 2;
  if (degraded || lateSources.length > 0) {
    // Keep a very short CDN copy so a burst of visitors to the same spot
    // doesn't hammer the upstreams, but never keep it in Redis.
    return {
      redisTtlSeconds: 0,
      cacheControl: `public, s-maxage=${DEGRADED_CDN_SECONDS}`,
      level: degraded ? "degraded" : "partial",
      failedSources: [...failedSources, ...lateSources],
    };
  }

  if (failedSources.length === 1) {
    return {
      redisTtlSeconds: PARTIAL_CACHE_SECONDS,
      cacheControl: `public, s-maxage=${PARTIAL_CACHE_SECONDS}, stale-while-revalidate=60`,
      level: "partial",
      failedSources,
    };
  }

  return {
    redisTtlSeconds: FULL_CACHE_SECONDS,
    // Weather and alerts go stale fast, so keep the CDN copy as short as the Redis copy.
    cacheControl: `public, s-maxage=${FULL_CACHE_SECONDS}, stale-while-revalidate=600`,
    level: "full",
    failedSources,
  };
}

/** Cache-Control for an error response: never cache it. */
export const GEODATA_ERROR_CACHE_CONTROL = "no-store";

/**
 * Turns Promise.allSettled results into the list of failed source names.
 * Only names listed in `core` count.
 */
export function collectFailedSources(
  results: Record<string, PromiseSettledResult<unknown>>,
  core: readonly string[],
): string[] {
  return core.filter((name) => results[name]?.status === "rejected");
}
