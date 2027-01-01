import {
  buildFirmsBoundingBox,
  combineActiveFires,
  fetchFireHazardSummary,
  isFirmsSourceCurrent,
  parseActiveFires,
} from "@/lib/nasa-firms";

const HEADER =
  "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight";
const NEAR = "8.1,20.0,341.2,0.4,0.4,2026-12-30,1112,N21,VIIRS,n,2.0NRT,290.1,5.2,D";
const FAR = "9.0,20.0,367.0,0.4,0.4,2026-12-30,1112,N21,VIIRS,n,2.0NRT,291.1,6.1,D";
const OUTSIDE = "9.5,21.0,380.0,0.4,0.4,2026-12-30,1112,N21,VIIRS,n,2.0NRT,291.1,6.1,D";
const HERE = { lat: 8, lng: 20 };

describe("parseActiveFires", () => {
  it("counts only what is within 50 km, with the nearest and its direction", () => {
    const fires = parseActiveFires([HEADER, OUTSIDE, FAR, NEAR].join("\n"), HERE);
    expect(fires?.count).toBe(1);
    expect(fires?.nearestKm).toBeCloseTo(11.1, 0);
    expect(fires?.nearestBearingDeg).toBeCloseTo(0, 0);
    expect(fires?.maxBrightnessK).toBe(341.2);
  });

  it("keeps the nearest one even when none is close enough to count", () => {
    const fires = parseActiveFires([HEADER, FAR, OUTSIDE].join("\n"), HERE);
    expect(fires?.count).toBe(0);
    expect(fires?.nearestKm).toBeCloseTo(111.2, 0);
  });

  it("ignores the corners of the box, where a nearer one could be missed", () => {
    expect(parseActiveFires([HEADER, OUTSIDE].join("\n"), HERE)).toMatchObject({ count: 0, nearestKm: null });
  });

  it("reads a header with no rows as zero", () => {
    expect(parseActiveFires(HEADER, HERE)).toEqual({
      count: 0,
      nearestKm: null,
      nearestBearingDeg: null,
      maxBrightnessK: null,
    });
  });

  it("does not read a FIRMS error line as zero fires", () => {
    expect(parseActiveFires("Invalid MAP_KEY.", HERE)).toBeNull();
    expect(parseActiveFires("", HERE)).toBeNull();
  });
});

describe("buildFirmsBoundingBox", () => {
  it.each([0, 45, 65, -50])("holds the whole 150 km search circle at latitude %s", (lat) => {
    const [west, south, east, north] = buildFirmsBoundingBox({ lat, lng: 20 }).split(",").map(Number);
    expect((20 - west) * 111 * Math.cos((lat * Math.PI) / 180)).toBeGreaterThanOrEqual(149);
    expect((east - 20) * 111 * Math.cos((lat * Math.PI) / 180)).toBeGreaterThanOrEqual(149);
    expect((lat - south) * 111).toBeGreaterThanOrEqual(149);
    expect((north - lat) * 111).toBeGreaterThanOrEqual(149);
    // Not the old 10 degree box.
    expect(north - south).toBeLessThan(3);
  });
});

describe("combineActiveFires", () => {
  it("does not add up two satellites that saw the same fires", () => {
    expect(
      combineActiveFires([
        { count: 10, nearestKm: 4, nearestBearingDeg: 90, maxBrightnessK: 330 },
        { count: 12, nearestKm: 6, nearestBearingDeg: 180, maxBrightnessK: 350 },
      ]),
    ).toEqual({ count: 12, nearestKm: 4, nearestBearingDeg: 90, maxBrightnessK: 350 });
  });

  it("is unknown when neither answered", () => {
    expect(combineActiveFires([null, null])).toBeNull();
  });
});

describe("fetchFireHazardSummary", () => {
  const realFetch = global.fetch;
  const realKey = process.env.NASA_FIRMS_MAP_KEY;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    process.env.NASA_FIRMS_MAP_KEY = "secret-key";
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.NASA_FIRMS_MAP_KEY;
    else process.env.NASA_FIRMS_MAP_KEY = realKey;
  });

  it("no longer asks the retired Suomi NPP satellite", async () => {
    const urls: string[] = [];
    global.fetch = jest.fn(async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return new Response([HEADER, NEAR].join("\n"));
    }) as typeof fetch;
    const summary = await fetchFireHazardSummary(HERE);
    expect(summary.activeFireCount7d).toBe(1);
    expect(urls).toHaveLength(2);
    expect(urls.join(" ")).not.toContain("SNPP");
  });

  it("uses the other satellite when one fails", async () => {
    global.fetch = jest.fn(async (url: RequestInfo | URL) =>
      String(url).includes("NOAA21")
        ? new Response("busy", { status: 503 })
        : new Response([HEADER, NEAR, NEAR, FAR].join("\n")),
    ) as typeof fetch;
    expect(await fetchFireHazardSummary(HERE)).toMatchObject({
      activeFireCount7d: 2,
      activeFireRadiusKm: 50,
      nearestFireKm: 11.1,
    });
  });

  it("says unknown, not zero, when FIRMS sends an error line with HTTP 200", async () => {
    global.fetch = jest.fn(async () => new Response("Invalid MAP_KEY.")) as typeof fetch;
    const summary = await fetchFireHazardSummary(HERE);
    expect(summary.activeFireCount7d).toBeNull();
    expect(summary.dataSource).toBeNull();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret-key");
  });
});

describe("isFirmsSourceCurrent", () => {
  const now = new Date("2026-12-31T06:00:00Z");
  const csv = [
    "data_id,min_date,max_date",
    "VIIRS_NOAA20_NRT,2026-08-01,2026-12-31",
    "VIIRS_SNPP_NRT,2026-08-01,2026-11-02",
  ].join("\n");

  it("spots a satellite that stopped", () => {
    expect(isFirmsSourceCurrent(csv, "VIIRS_NOAA20_NRT", now)).toBe(true);
    expect(isFirmsSourceCurrent(csv, "VIIRS_SNPP_NRT", now)).toBe(false);
  });

  it("is not current when the source or the table is missing", () => {
    expect(isFirmsSourceCurrent(csv, "VIIRS_NOAA21_NRT", now)).toBe(false);
    expect(isFirmsSourceCurrent("Invalid MAP_KEY.", "VIIRS_NOAA20_NRT", now)).toBe(false);
  });
});
