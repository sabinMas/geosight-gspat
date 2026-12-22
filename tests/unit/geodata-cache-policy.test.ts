import {
  collectFailedSources,
  decideGeodataCachePolicy,
  DEGRADED_CDN_SECONDS,
  FULL_CACHE_SECONDS,
  PARTIAL_CACHE_SECONDS,
} from "@/lib/geodata-cache-policy";

describe("decideGeodataCachePolicy", () => {
  it("caches a complete result for an hour", () => {
    const policy = decideGeodataCachePolicy({ hasWeather: true, failedCoreSources: [] });
    expect(policy.level).toBe("full");
    expect(policy.redisTtlSeconds).toBe(FULL_CACHE_SECONDS);
    expect(policy.cacheControl).toContain(`s-maxage=${FULL_CACHE_SECONDS}`);
    expect(policy.failedSources).toEqual([]);
  });

  it("caches a result with one hole for ten minutes", () => {
    const policy = decideGeodataCachePolicy({
      hasWeather: true,
      failedCoreSources: ["flood zone"],
    });
    expect(policy.level).toBe("partial");
    expect(policy.redisTtlSeconds).toBe(PARTIAL_CACHE_SECONDS);
    expect(policy.cacheControl).toContain(`s-maxage=${PARTIAL_CACHE_SECONDS}`);
  });

  it("never stores a result without weather in Redis", () => {
    const policy = decideGeodataCachePolicy({ hasWeather: false, failedCoreSources: [] });
    expect(policy.level).toBe("degraded");
    expect(policy.redisTtlSeconds).toBe(0);
    expect(policy.cacheControl).toBe(`public, s-maxage=${DEGRADED_CDN_SECONDS}`);
    expect(policy.failedSources).toEqual(["weather"]);
  });

  it("treats two or more failed sources as degraded", () => {
    const policy = decideGeodataCachePolicy({
      hasWeather: true,
      failedCoreSources: ["infrastructure", "elevation"],
    });
    expect(policy.level).toBe("degraded");
    expect(policy.redisTtlSeconds).toBe(0);
    expect(policy.failedSources).toEqual(["elevation", "infrastructure"]);
  });

  it("counts a repeated source name once", () => {
    const policy = decideGeodataCachePolicy({
      hasWeather: true,
      failedCoreSources: ["elevation", "elevation"],
    });
    expect(policy.level).toBe("partial");
  });
});

describe("collectFailedSources", () => {
  it("returns only the core sources that rejected", () => {
    const failed = collectFailedSources(
      {
        elevation: { status: "fulfilled", value: 120 },
        infrastructure: { status: "rejected", reason: new Error("timeout") },
        soil: { status: "rejected", reason: new Error("down") },
      },
      ["elevation", "infrastructure"],
    );
    expect(failed).toEqual(["infrastructure"]);
  });
});
