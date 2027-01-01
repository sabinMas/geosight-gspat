import { parseUsgsNumber } from "@/lib/usgs-water-api";
import { getNearbyStreamGauges, pickNearbyReadings, type UsgsReading } from "@/lib/water";

// Shapes copied from real USGS answers on December 31, 2026.
const NOW = new Date("2027-01-01T07:45:00Z");
const auburn = { lat: 47.3123, lng: -122.2035 };

const reading = (
  site: string,
  value: string | null,
  time = "2027-01-01T07:00:00+00:00",
  coordinates: number[] = [-122.2035, 47.3123],
): UsgsReading => ({
  id: `${site}-${time}`,
  geometry: { coordinates },
  properties: { monitoring_location_id: site, value, time, unit_of_measure: "ft^3/s" },
});

describe("parseUsgsNumber", () => {
  it.each([
    ["1020", 1020],
    ["0", 0],
    ["-184", -184],
    [11560, 11560],
    ["", null],
    [" ", null],
    [null, null],
    [undefined, null],
    ["Ice", null],
    ["-999999", null],
  ])("%p -> %p", (value, expected) => {
    expect(parseUsgsNumber(value)).toBe(expected);
  });
});

describe("pickNearbyReadings", () => {
  it("sorts by distance and drops gauges outside the radius", () => {
    const rows = pickNearbyReadings(
      [
        reading("USGS-2", "113", undefined, [-122.165, 47.3123]),
        reading("USGS-1", "911"),
        reading("USGS-3", "5", undefined, [-121.3, 47.8]),
      ],
      auburn,
      50,
      NOW,
    );
    expect(rows.map((row) => [row.siteId, row.dischargeCfs])).toEqual([
      ["USGS-1", 911],
      ["USGS-2", 113],
    ]);
  });

  it("keeps a real zero but reads a missing value as unknown", () => {
    const rows = pickNearbyReadings([reading("USGS-1", "0"), reading("USGS-2", null)], auburn, 50, NOW);
    expect(rows.map((row) => row.dischargeCfs).sort()).toEqual([0, null]);
  });

  it("shows a gauge that last reported days ago with its flow unknown", () => {
    const [row] = pickNearbyReadings([reading("USGS-1", "911", "2026-12-28T07:00:00+00:00")], auburn, 50, NOW);
    expect(row.dischargeCfs).toBeNull();
  });

  it("lists a gauge with two flow sensors once, with its newest current value", () => {
    const rows = pickNearbyReadings(
      [
        reading("USGS-1", "800", "2027-01-01T05:00:00+00:00"),
        reading("USGS-1", "911", "2027-01-01T07:00:00+00:00"),
        reading("USGS-1", null, "2027-01-01T07:30:00+00:00"),
      ],
      auburn,
      50,
      NOW,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].dischargeCfs).toBe(911);
  });
});

describe("getNearbyStreamGauges", () => {
  const realFetch = global.fetch;
  const savedKey = process.env.USGS_WATER_API_KEY;
  const fresh = new Date().toISOString();
  let calls: Array<{ url: URL; headers: Record<string, string> }> = [];

  function answer(readings: () => Response, locations: () => Response) {
    calls = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, headers: init?.headers as Record<string, string> });
      return url.pathname.includes("latest-continuous") ? readings() : locations();
    }) as typeof fetch;
  }
  const json = (features: unknown[]) => () => Response.json({ type: "FeatureCollection", features });
  const down = () => new Response("down", { status: 503 });

  beforeEach(() => {
    delete process.env.USGS_WATER_API_KEY;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    global.fetch = realFetch;
    if (savedKey === undefined) delete process.env.USGS_WATER_API_KEY;
    else process.env.USGS_WATER_API_KEY = savedKey;
    jest.restoreAllMocks();
  });

  it("joins flows with names and drainage areas, and leaves out springs", async () => {
    answer(
      json([reading("USGS-12113000", "911", fresh), reading("USGS-999", "4", fresh)]),
      json([
        {
          id: "USGS-12113000",
          properties: { monitoring_location_name: "GREEN RIVER NEAR AUBURN, WA", site_type_code: "ST", drainage_area: 399 },
        },
        { id: "USGS-999", properties: { monitoring_location_name: "A SPRING", site_type_code: "SP" } },
      ]),
    );
    await expect(getNearbyStreamGauges(auburn.lat, auburn.lng)).resolves.toEqual([
      {
        siteNumber: "12113000",
        siteName: "GREEN RIVER NEAR AUBURN, WA",
        distanceKm: 0,
        dischargeCfs: 911,
        drainageAreaSqMi: 399,
      },
    ]);
    expect(calls.every(({ url }) => url.host === "api.waterdata.usgs.gov")).toBe(true);
    expect(calls[0].url.searchParams.get("time")).toBe("P7D");
    expect(calls[0].headers).not.toHaveProperty("X-Api-Key");
  });

  it("sends the key when there is one", async () => {
    process.env.USGS_WATER_API_KEY = "test-key";
    answer(json([]), json([]));
    await expect(getNearbyStreamGauges(auburn.lat, auburn.lng)).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0].headers["X-Api-Key"]).toBe("test-key");
  });

  it("keeps the flows when the names don't load", async () => {
    answer(json([reading("USGS-12113000", "911", fresh)]), down);
    const [gauge] = await getNearbyStreamGauges(auburn.lat, auburn.lng);
    expect(gauge).toMatchObject({ siteName: "USGS gauge 12113000", dischargeCfs: 911, drainageAreaSqMi: null });
  });

  it("throws when USGS doesn't answer, instead of saying there are no gauges", async () => {
    answer(down, json([]));
    await expect(getNearbyStreamGauges(auburn.lat, auburn.lng)).rejects.toThrow("503");
    answer(() => Response.json({ code: "OVER_RATE_LIMIT" }), json([]));
    await expect(getNearbyStreamGauges(auburn.lat, auburn.lng)).rejects.toThrow("feature list");
  });
});
