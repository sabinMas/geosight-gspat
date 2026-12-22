import { getNearbyCanadianGauges, isNearCanada, parseEcccGauges } from "@/lib/eccc-hydrometric";

const hope = { lat: 49.38, lng: -121.45 };

function feature(station: string, name: string, time: string, discharge: number | null, lng = -121.45, lat = 49.38) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [lng, lat] as [number, number] },
    properties: { STATION_NUMBER: station, STATION_NAME: name, DATETIME: time, LEVEL: 3.2, DISCHARGE: discharge },
  };
}

describe("parseEcccGauges", () => {
  it("keeps each station's newest reading and converts m³/s to cfs", () => {
    const gauges = parseEcccGauges(
      {
        features: [
          feature("08MF005", "FRASER RIVER AT HOPE", "2026-12-22T05:00:00Z", 900),
          feature("08MF005", "FRASER RIVER AT HOPE", "2026-12-22T06:00:00Z", 1000),
          feature("08MF005", "FRASER RIVER AT HOPE", "2026-12-22T05:30:00Z", 950),
        ],
      },
      hope,
    );
    expect(gauges).toHaveLength(1);
    expect(gauges[0]).toMatchObject({
      siteNumber: "08MF005",
      siteName: "Fraser River at Hope",
      dischargeCfs: 35314.7,
      drainageAreaSqMi: null,
      distanceKm: 0,
    });
  });

  it("keeps level-only stations with no discharge and drops far ones", () => {
    const gauges = parseEcccGauges(
      {
        features: [
          feature("08MH001", "CHILLIWACK RIVER AT VEDDER CROSSING", "2026-12-22T06:00:00Z", null, -121.96, 49.1),
          feature("08NM116", "FAR AWAY CREEK", "2026-12-22T06:00:00Z", 5, -119.5, 49.9),
        ],
      },
      hope,
    );
    expect(gauges.map((gauge) => gauge.siteNumber)).toEqual(["08MH001"]);
    expect(gauges[0].dischargeCfs).toBeNull();
  });

  it("ignores features with no station or geometry", () => {
    expect(parseEcccGauges({ features: [{ properties: {} }, { geometry: null }] }, hope)).toEqual([]);
  });
});

describe("getNearbyCanadianGauges", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("asks for a bbox and recent window, newest first", async () => {
    const urls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ features: [feature("08MF005", "FRASER RIVER AT HOPE", "2026-12-22T06:00:00Z", 1)] }));
    }) as typeof fetch;

    const gauges = await getNearbyCanadianGauges(hope, 50, new Date("2026-12-22T06:10:00Z"));
    expect(gauges).toHaveLength(1);
    const url = new URL(urls[0]);
    expect(url.searchParams.get("bbox")).toBe("-121.9500,48.8800,-120.9500,49.8800");
    expect(url.searchParams.get("datetime")).toBe("2026-12-22T03:10:00Z/..");
    expect(url.searchParams.get("sortby")).toBe("-DATETIME");
  });

  it("retries without sortby if the server rejects it", async () => {
    const urls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return urls.length === 1
        ? new Response("bad sortby", { status: 400 })
        : new Response(JSON.stringify({ features: [] }));
    }) as typeof fetch;

    await expect(getNearbyCanadianGauges(hope)).resolves.toEqual([]);
    expect(urls).toHaveLength(2);
    expect(new URL(urls[1]).searchParams.has("sortby")).toBe(false);
  });

  it("throws on a server error so the brief can mark the source down", async () => {
    global.fetch = jest.fn(async () => new Response("oops", { status: 503 })) as typeof fetch;
    await expect(getNearbyCanadianGauges(hope)).rejects.toThrow("503");
  });
});

describe("isNearCanada", () => {
  it.each([
    [49.38, -121.45, true],
    [62.45, -114.37, true],
    [48.75, -122.48, true],
    [45.5, -73.57, true],
    [32.72, -117.16, false],
    [19.43, -99.13, false],
  ])("%f, %f -> %s", (lat, lng, expected) => {
    expect(isNearCanada({ lat, lng })).toBe(expected);
  });
});
