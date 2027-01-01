/**
 * The earthquake card sends no `years`, so the route's own default decides how
 * far back people see.
 */
import { NextRequest } from "next/server";
import { GET } from "@/app/api/earthquake-history/route";
import { GET as GET_ROUTE } from "@/app/api/route/route";
import { describeQuakeHistory } from "@/components/Explore/EarthquakeHistoryCard";
import { getCoordinatesFromSearchParams, parseCoordinate } from "@/lib/request-guards";
import { EARTHQUAKE_QUERY_LIMIT, fetchEarthquakeHistory } from "@/lib/usgs-earthquake-history";

const quakes = (count: number) => ({
  features: Array.from({ length: count }, (_, i) => ({
    properties: { mag: 7 - i * 0.0005, time: Date.UTC(2024, 5, 1), place: `Quake ${i}` },
    geometry: { coordinates: [-121.6, 39.7, 5] },
  })),
});

describe("earthquake history", () => {
  const realFetch = global.fetch;
  let found = 0;
  let asked: URL | null = null;

  beforeEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    global.fetch = jest.fn(async (url: RequestInfo | URL) => {
      asked = new URL(String(url));
      return new Response(JSON.stringify(quakes(found)));
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  async function yearsSearched(query: string) {
    const response = await GET(new NextRequest(`http://localhost/api/earthquake-history?lat=39.76&lng=-121.62${query}`));
    return ((await response.json()) as { yearsSearched: number }).yearsSearched;
  }

  it("covers 5 years when the card sends no years", async () => {
    expect(await yearsSearched("")).toBe(5);
    expect(await yearsSearched("&years=")).toBe(5);
    expect(await yearsSearched("&years=2")).toBe(2);
    expect(await yearsSearched("&years=99")).toBe(10);
  });

  it("counts a busy area in full and sends the biggest 500", async () => {
    found = 1_200;
    const history = await fetchEarthquakeHistory({ lat: 39.76, lng: -121.62 }, 5);
    expect(asked?.searchParams.get("limit")).toBe(String(EARTHQUAKE_QUERY_LIMIT));
    expect(history.totalCount).toBe(1_200);
    expect(history.countByYear).toEqual({ "2024": 1_200 });
    expect(history.capped).toBe(false);
    expect(history.events).toHaveLength(500);
    expect(history.events[0].place).toBe("Quake 0");
  });

  it("says at least when USGS has more than one answer holds", async () => {
    found = EARTHQUAKE_QUERY_LIMIT;
    const history = await fetchEarthquakeHistory({ lat: 39.76, lng: -121.62 }, 5);
    expect(history.capped).toBe(true);
    expect(describeQuakeHistory(history)).toMatchObject({ events: "5,000+ events", years: "5 years" });
  });

  it("gets the grammar right for ones", () => {
    const one = { events: [], countByYear: {}, maxMag: 3, totalCount: 1, yearsSearched: 1 };
    expect(describeQuakeHistory(one)).toEqual({ events: "1 event", earthquakes: "1 earthquake", years: "1 year", window: "year" });
  });
});

describe("missing numbers in a query string", () => {
  it("are missing, not zero", () => {
    expect(parseCoordinate(null)).toBeNull();
    expect(parseCoordinate("")).toBeNull();
    expect(parseCoordinate("  ")).toBeNull();
    expect(parseCoordinate("abc")).toBeNull();
    expect(parseCoordinate("0")).toBe(0);
    expect(parseCoordinate("-121.62")).toBe(-121.62);
    expect(getCoordinatesFromSearchParams(new URLSearchParams("lat=47.6"))).toBeNull();
    expect(getCoordinatesFromSearchParams(new URLSearchParams(""))).toBeNull();
  });

  it("make the walking route ask again instead of routing from 0,0", async () => {
    const response = await GET_ROUTE(new NextRequest("http://localhost/api/route?fromLat=47&fromLng=-121"));
    expect(response.status).toBe(400);
  });
});
