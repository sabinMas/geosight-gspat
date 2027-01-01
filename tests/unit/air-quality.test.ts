import { getAirQuality, toAqiCategory } from "@/lib/air-quality";
import { formatReadingTime } from "@/lib/reading-time";

const SPOT = [38.58, -121.49] as const;
const NOW = Date.parse("2027-01-01T20:00:00Z");
const RECENT = "2027-01-01T19:00:00Z";
const OLD = "2026-08-14T19:00:00Z";
const realFetch = global.fetch;
let warn: jest.SpyInstance;

function station(id: number, latOffset: number, last: string | null = RECENT, parameter = "pm25") {
  return {
    id,
    name: `Station ${id}`,
    coordinates: { latitude: SPOT[0] + latOffset, longitude: SPOT[1] },
    sensors: [{ id: id * 10, parameter: { name: parameter } }],
    datetimeLast: last ? { utc: last } : null,
  };
}
const reading = (sensorsId: number, value: number, utc = RECENT) => ({ sensorsId, value, datetime: { utc } });

function serve(locations: (radius: number) => unknown[], latest: Record<number, unknown[]>) {
  const urls: URL[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    const match = /locations\/(\d+)\/latest/.exec(url.pathname);
    const results = match ? latest[Number(match[1])] : locations(Number(url.searchParams.get("radius")));
    return new Response(JSON.stringify({ results }));
  }) as typeof fetch;
  return urls;
}

beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  global.fetch = realFetch;
});

describe("getAirQuality", () => {
  it("stays inside OpenAQ's 25 km limit", async () => {
    const urls = serve(() => [station(1, 0.01)], { 1: [reading(10, 7)] });
    await getAirQuality(...SPOT, NOW);
    expect(Number(urls[0].searchParams.get("radius"))).toBeLessThanOrEqual(25_000);
  });

  it("uses the nearest station, whatever order they come in, with the time of its reading", async () => {
    serve(() => [station(1, 0.1), station(2, 0.02)], { 1: [reading(10, 80)], 2: [reading(20, 7)] });
    expect(await getAirQuality(...SPOT, NOW)).toMatchObject({
      stationName: "Station 2",
      pm25: 7,
      aqiCategory: "Good",
      measuredAt: "2027-01-01T19:00:00.000Z",
    });
  });

  it("skips a station that went quiet months ago", async () => {
    serve(() => [station(1, 0.01, OLD), station(2, 0.05, null), station(3, 0.1)], {
      1: [reading(10, 3, OLD)],
      2: [reading(20, 4, OLD)],
      3: [reading(30, 60)],
    });
    expect(await getAirQuality(...SPOT, NOW)).toMatchObject({ stationName: "Station 3", aqiCategory: "Unhealthy" });
  });

  it("skips stations without particle sensors and broken negative readings", async () => {
    serve(() => [station(1, 0.01, RECENT, "o3"), station(2, 0.02), station(3, 0.03)], {
      2: [reading(20, -999)],
      3: [reading(30, 12)],
    });
    expect(await getAirQuality(...SPOT, NOW)).toMatchObject({ stationName: "Station 3", aqiCategory: "Moderate" });
  });

  it("looks closer in when the first page is full, so the nearest isn't missed", async () => {
    const page = Array.from({ length: 100 }, (_, index) => station(index + 100, 0.15));
    serve((radius) => (radius > 5_000 ? page : [station(1, 0.01)]), { 1: [reading(10, 7)] });
    expect((await getAirQuality(...SPOT, NOW))?.stationName).toBe("Station 1");
  });

  it("is null when there is no recent reading, and throws when OpenAQ fails", async () => {
    serve(() => [], {});
    expect(await getAirQuality(...SPOT, NOW)).toBeNull();
    global.fetch = jest.fn(async () => new Response("no key", { status: 401 })) as typeof fetch;
    await expect(getAirQuality(...SPOT, NOW)).rejects.toThrow("401");
  });
});

describe("toAqiCategory", () => {
  it.each([
    [9.0, "Good"],
    [9.09, "Good"],
    [9.1, "Moderate"],
    [35.5, "Unhealthy for Sensitive Groups"],
    [55.5, "Unhealthy"],
    [125.5, "Very Unhealthy"],
    [225.5, "Hazardous"],
  ])("puts PM2.5 of %s in %s, by the 2024 EPA cut-offs", (pm25, category) => {
    expect(toAqiCategory(pm25, null)).toBe(category);
  });

  it("goes by the worse of PM2.5 and PM10", () => {
    expect(toAqiCategory(5, 300)).toBe("Unhealthy");
  });
});

describe("formatReadingTime", () => {
  it("adds the day when it wasn't today", () => {
    const now = new Date(2027, 0, 1, 14, 0);
    expect(formatReadingTime(new Date(2027, 0, 1, 13, 0).toISOString(), now)).toBe("1:00 PM");
    expect(formatReadingTime(new Date(2026, 11, 30, 13, 0).toISOString(), now)).toBe("1:00 PM on Wed, Dec 30");
    expect(formatReadingTime(undefined, now)).toBeNull();
  });
});
