import { fetchElevationsWithSource, fetchElevationWithSource } from "@/lib/usgs";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("elevation source chain", () => {
  const realFetch = global.fetch;
  let calls: string[];

  beforeEach(() => {
    calls = [];
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  it("uses one batched Open-Meteo call for points outside the US", async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("open-meteo")) return jsonResponse({ elevation: [210, 25] });
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    // Torngat Mountains, Labrador (east of the US-ish box) and Buenos Aires.
    const results = await fetchElevationsWithSource([
      { lat: 58.75, lng: -63.7 },
      { lat: -34.6, lng: -58.38 },
    ]);

    expect(results).toEqual([
      { value: 210, source: "open-meteo-copernicus" },
      { value: 25, source: "open-meteo-copernicus" },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("latitude=58.75000,-34.60000");
  });

  it("prefers USGS for US points and fills its gaps from Open-Meteo", async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("epqs")) {
        // First point answers; second gets the EPQS no-data value.
        return url.includes("y=46.5")
          ? jsonResponse({ value: "1203.4" })
          : jsonResponse({ value: -1000000 });
      }
      if (url.includes("open-meteo")) return jsonResponse({ elevation: [880] });
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    const results = await fetchElevationsWithSource([
      { lat: 46.5, lng: -120.5 },
      { lat: 47.1, lng: -121.2 },
    ]);

    expect(results[0]).toEqual({ value: 1203.4, source: "usgs-epqs" });
    expect(results[1]).toEqual({ value: 880, source: "open-meteo-copernicus" });
    expect(calls.filter((url) => url.includes("open-meteo"))).toHaveLength(1);
  });

  it("falls back to one batched OpenTopoData call when Open-Meteo is down", async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("open-meteo")) return jsonResponse({ reason: "down" }, 503);
      if (url.includes("opentopodata")) {
        return jsonResponse({ results: [{ elevation: 12 }, { elevation: null }] });
      }
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;

    const results = await fetchElevationsWithSource([
      { lat: -12.05, lng: -77.04 },
      { lat: -70, lng: -60 },
    ]);

    expect(results).toEqual([
      { value: 12, source: "opentopodata-srtm" },
      { value: null, source: null },
    ]);
    expect(calls.filter((url) => url.includes("opentopodata"))).toHaveLength(1);
    expect(calls.find((url) => url.includes("opentopodata"))).toContain("|");
  });

  it("returns null with no source when every service fails", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("network down");
    }) as typeof fetch;

    await expect(fetchElevationWithSource({ lat: 19.43, lng: -99.13 })).resolves.toEqual({
      value: null,
      source: null,
    });
  });
});
