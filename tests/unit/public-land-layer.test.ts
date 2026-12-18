import {
  PUBLIC_LAND_MAX_FEATURES,
  bboxContains,
  bboxTouchesUs,
  buildPublicLandUrl,
  fetchPublicLand,
  paddedFetchBbox,
  type Bbox,
} from "@/lib/public-land-layer";

describe("public land layer", () => {
  const view: Bbox = [-121.9, 46.7, -121.6, 46.95];

  it("pads and snaps the fetch box so it covers the view", () => {
    const padded = paddedFetchBbox(view);
    expect(bboxContains(padded, view)).toBe(true);
    expect(padded[2] - padded[0]).toBeGreaterThan(view[2] - view[0]);
  });

  it("reuses the same box for a small pan", () => {
    const nudged: Bbox = [view[0] + 0.01, view[1] + 0.01, view[2] + 0.01, view[3] + 0.01];
    expect(bboxContains(paddedFetchBbox(view), nudged)).toBe(true);
  });

  it("only fetches near the US", () => {
    expect(bboxTouchesUs(view)).toBe(true);
    expect(bboxTouchesUs([2.2, 48.8, 2.5, 48.9])).toBe(false);
  });

  it("asks PAD-US for simplified GeoJSON in the box", () => {
    const url = new URL(buildPublicLandUrl(view, 0.0001234));
    expect(url.searchParams.get("f")).toBe("geojson");
    expect(url.searchParams.get("geometry")).toBe(view.join(","));
    expect(url.searchParams.get("outFields")).toBe("Unit_Nm,Mang_Type,Pub_Access");
    expect(url.searchParams.get("maxAllowableOffset")).toBe("0.00012");
    expect(url.searchParams.get("resultRecordCount")).toBe(String(PUBLIC_LAND_MAX_FEATURES));
  });

  it("flags a truncated response", async () => {
    const feature = {
      type: "Feature",
      properties: { Mang_Type: "FED" },
      geometry: { type: "Point", coordinates: [0, 0] },
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ type: "FeatureCollection", features: [feature], exceededTransferLimit: true }),
    }) as unknown as typeof fetch;
    const result = await fetchPublicLand(view, 0.0001);
    expect(result.data.features).toHaveLength(1);
    expect(result.truncated).toBe(true);
  });

  it("throws on a service error", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ error: { code: 400 } }),
    }) as unknown as typeof fetch;
    await expect(fetchPublicLand(view, 0.0001)).rejects.toThrow();
  });
});
