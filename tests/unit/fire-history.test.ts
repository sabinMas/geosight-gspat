import { fetchFireHistory, parseFireCsv } from "@/lib/fire-history";

const CSV = [
  "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight",
  "46.1,-120.2,330.5,0.4,0.4,2023-08-01,1012,N,VIIRS,n,2,290.1,5.2,D",
  "46.2,-120.3,341.0,0.4,0.4,2023-08-02,1012,N,VIIRS,n,2,291.1,6.1,D",
].join("\n");

describe("parseFireCsv", () => {
  it("counts detections and finds the hottest", () => {
    expect(parseFireCsv(CSV)).toEqual({ count: 2, maxBrightness: 341 });
  });

  it("reads a header-only CSV as zero fires", () => {
    expect(parseFireCsv(CSV.split("\n")[0])).toEqual({ count: 0, maxBrightness: null });
  });

  it("treats a FIRMS text error as no answer, not as zero fires", () => {
    expect(parseFireCsv("Invalid MAP_KEY.")).toBeNull();
    expect(parseFireCsv("Invalid day range. Expects [1..10].")).toBeNull();
    expect(parseFireCsv("")).toBeNull();
  });
});

describe("fetchFireHistory", () => {
  const realFetch = global.fetch;
  const realKey = process.env.NASA_FIRMS_MAP_KEY;

  afterEach(() => {
    global.fetch = realFetch;
    if (realKey === undefined) delete process.env.NASA_FIRMS_MAP_KEY;
    else process.env.NASA_FIRMS_MAP_KEY = realKey;
  });

  it("is unavailable without a key, instead of five fire-free years", async () => {
    delete process.env.NASA_FIRMS_MAP_KEY;
    const summary = await fetchFireHistory({ lat: 46, lng: -120 }, 5);
    expect(summary.status).toBe("unavailable");
    expect(summary.unavailableYears).toHaveLength(5);
  });

  it("marks failed years and keeps the rest", async () => {
    process.env.NASA_FIRMS_MAP_KEY = "test";
    let call = 0;
    global.fetch = jest.fn(async () => {
      call += 1;
      return call === 2 ? new Response("Invalid day range.", { status: 200 }) : new Response(CSV);
    }) as typeof fetch;

    const summary = await fetchFireHistory({ lat: 46, lng: -120 }, 3);
    expect(summary.status).toBe("partial");
    expect(summary.unavailableYears).toHaveLength(1);
    expect(summary.totalDetections).toBe(4);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
});
