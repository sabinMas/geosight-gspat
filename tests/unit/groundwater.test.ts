import { getNearbyGroundwaterWells } from "@/lib/groundwater";

const sacramento = { lat: 38.4561, lng: -121.5003 };

describe("getNearbyGroundwaterWells", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it("asks only the new USGS service", async () => {
    const urls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return Response.json({
        features: String(input).includes("field-measurements")
          ? [
              {
                geometry: { coordinates: [-121.21, 38.41] },
                properties: { monitoring_location_id: "USGS-384", value: "", time: "2026-12-11", time_of_day: null },
              },
            ]
          : [],
      });
    }) as typeof fetch;

    const result = await getNearbyGroundwaterWells(sacramento);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some((url) => url.includes("waterservices"))).toBe(false);
    // An empty reading is unknown, not water at the surface.
    expect(result.nearestWell?.currentLevelFt).toBeNull();
    // Same day everywhere in the US, not the evening before.
    expect(result.nearestWell?.measurementDate).toBe("2026-12-11T12:00:00+00:00");
  });

  it("throws when USGS doesn't answer", async () => {
    global.fetch = jest.fn(async () => new Response("down", { status: 503 })) as typeof fetch;
    await expect(getNearbyGroundwaterWells(sacramento)).rejects.toThrow("503");
  });

  it("doesn't ask outside the US", async () => {
    global.fetch = jest.fn() as typeof fetch;
    await expect(getNearbyGroundwaterWells({ lat: 51.18, lng: -115.57 })).resolves.toMatchObject({ wellCount: 0 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
