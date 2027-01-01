import { NextRequest } from "next/server";
import { GET as GET_PROFILE } from "@/app/api/elevation/route";
import { describeProfile } from "@/components/Terrain/ElevationProfile";
import { fetchElevationProfile, pickBriefElevation } from "@/lib/usgs";
import type { TerrainDerivatives } from "@/types";

jest.mock("@turf/clusters-dbscan", () => ({ clustersDbscan: jest.fn() }));
jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));
jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  return { ...actual, after: (callback: () => unknown) => void callback() };
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const realFetch = global.fetch;
let calls: string[] = [];

/** EPQS down, Open-Meteo's 90 m model up, and the 3DEP 10 m slope window up, as on Dec 31, 2026. */
function installFetch({ epqs = false } = {}) {
  calls = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("epqs")) return epqs ? json({ value: 1000 }) : json({}, 503);
    if (url.includes("open-meteo.com/v1/elevation")) {
      const count = new URL(url).searchParams.get("latitude")!.split(",").length;
      return json({ elevation: Array.from({ length: count }, (_, i) => 1180 + i * 10) });
    }
    if (url.includes("/ned10m")) return json({ results: Array.from({ length: 9 }, (_, i) => ({ elevation: 1210.04 + i })) });
    return json({}, 503);
  }) as typeof fetch;
}

beforeAll(() => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterAll(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
});

describe("elevation in the brief", () => {
  const ned = { source: "usgs_3dep_10m", centerElevationM: 1214.04 } as TerrainDerivatives;
  const coarse = { value: 1180, source: "open-meteo-copernicus" } as const;

  it("uses the middle of the 10 m slope data before the 90 m model", () => {
    expect(pickBriefElevation(coarse, ned)).toEqual({ value: 1214, source: "usgs-3dep-10m" });
    expect(pickBriefElevation(null, ned)).toEqual({ value: 1214, source: "usgs-3dep-10m" });
  });

  it("keeps the USGS point lookup when it answered, and the 90 m model when that's all there is", () => {
    const epqs = { value: 1213.2, source: "usgs-epqs" } as const;
    expect(pickBriefElevation(epqs, ned)).toBe(epqs);
    expect(pickBriefElevation(coarse, null)).toBe(coarse);
    // The global 30 m window isn't USGS data.
    expect(pickBriefElevation(coarse, { ...ned, source: "mapzen_30m" })).toBe(coarse);
    expect(pickBriefElevation(null, null)).toEqual({ value: null, source: null });
  });

  it("says USGS 10 m for Yosemite when the point lookup is down", async () => {
    installFetch();
    const { GET } = await import("@/app/api/geodata/route");
    const response = await GET(new NextRequest("http://localhost/api/geodata?lat=37.7456&lng=-119.5936"));
    const body = await response.json();
    expect(body.elevationMeters).toBe(1214);
    expect(body.sources.elevation).toMatchObject({ provider: "USGS 3DEP 10 m (via OpenTopoData)", status: "live" });
  }, 20_000);
});

describe("the elevation profile", () => {
  it("takes the spot's own elevation from the middle sample, with no extra lookup", async () => {
    installFetch({ epqs: true });
    const response = await GET_PROFILE(
      new NextRequest("http://localhost/api/elevation?lat=37.7456&lng=-119.5936&lengthKm=10&samples=10"),
    );
    const body = await response.json();
    expect(body.profile).toHaveLength(11);
    expect(body.profile[5].distanceKm).toBe(5);
    expect(body.profile[5].coordinates.lng).toBeCloseTo(-119.5936, 4);
    expect(body.elevation).toBe(1000);
    expect(calls.filter((url) => url.includes("epqs"))).toHaveLength(11);
  });

  it("names the model that answered, and runs west to east", async () => {
    installFetch();
    const { profile, summary, sources } = await fetchElevationProfile({ lat: 46.5, lng: 8 }, { lengthKm: 10, samples: 11 });
    expect(sources).toEqual(["Open-Meteo Elevation (Copernicus DEM GLO-90)"]);
    expect(profile[0].coordinates.lng).toBeLessThan(profile[10].coordinates.lng);
    const text = describeProfile(profile, summary, sources)!;
    expect(text).toContain("west to east");
    expect(text).toContain("11 samples 0.6 mi (1.0 km) apart");
    expect(text).toContain("Copernicus");
    expect(text).not.toContain("USGS");
    expect(describeProfile([], null, [])).toBeNull();
  });
});
