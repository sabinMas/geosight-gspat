import {
  areaBbox,
  describeDownloadSize,
  lngLatToTile,
  planAreaTiles,
  tileBbox3857,
  tileUrl,
  tilesInBbox,
} from "@/lib/offline-area";

describe("offline map area", () => {
  it("finds the tile under a point", () => {
    expect(lngLatToTile(0, 0, 1)).toEqual({ x: 1, y: 1 });
    expect(lngLatToTile(-180, 85, 2)).toEqual({ x: 0, y: 0 });
    // Seattle at zoom 10.
    expect(lngLatToTile(-122.33, 47.61, 10)).toEqual({ x: 164, y: 357 });
  });

  it("covers a box with whole tiles", () => {
    const bbox = areaBbox({ lat: 47.61, lng: -122.33 }, 3);
    expect(tilesInBbox(bbox, 10).length).toBeLessThanOrEqual(2);
    expect(tilesInBbox(bbox, 14).length).toBeGreaterThan(4);
  });

  it("fills templates the way MapLibre does", () => {
    const tile = { x: 164, y: 357, z: 10 };
    expect(tileUrl("https://a/{z}/{y}/{x}", tile)).toBe("https://a/10/357/164");
    expect(tileUrl("https://a/{z}/{x}/{y}.pbf", tile, "tms")).toBe("https://a/10/164/666.pbf");
    expect(tileUrl("https://a?bbox={bbox-epsg-3857}", { x: 0, y: 0, z: 0 })).toBe(
      "https://a?bbox=-20037508.342789244,-20037508.342789244,20037508.342789244,20037508.342789244",
    );
  });

  it("matches the WMS bounding box for a tile", () => {
    const [minX, minY, maxX, maxY] = tileBbox3857(1, 0, 1).split(",").map(Number);
    expect(minX).toBeCloseTo(0, 6);
    expect(minY).toBeCloseTo(0, 6);
    expect(maxX).toBeCloseTo(20037508.34, 1);
    expect(maxY).toBeCloseTo(20037508.34, 1);
  });

  it("plans tiles across sources inside their zooms and bounds", () => {
    const center = { lat: 47.61, lng: -122.33 };
    const plan = planAreaTiles(
      [
        { template: "https://base/{z}/{y}/{x}", minzoom: 0, maxzoom: 19 },
        { template: "https://lidar?bbox={bbox-epsg-3857}", minzoom: 12, maxzoom: 17, bounds: [-180, 17.5, -64, 72] },
        { template: "https://elsewhere/{z}/{x}/{y}", minzoom: 0, maxzoom: 19, bounds: [0, 0, 10, 10] },
      ],
      center,
      { maxZoom: 13 },
    );
    expect(plan.maxZoom).toBe(13);
    expect(plan.urls.some((url) => url.startsWith("https://base/10/"))).toBe(true);
    expect(plan.urls.some((url) => url.startsWith("https://lidar?bbox="))).toBe(true);
    expect(plan.urls.some((url) => url.startsWith("https://elsewhere"))).toBe(false);
    expect(new Set(plan.urls).size).toBe(plan.urls.length);
  });

  it("drops detailed zooms to stay under the tile limit", () => {
    const plan = planAreaTiles(
      [{ template: "https://base/{z}/{y}/{x}", minzoom: 0, maxzoom: 19 }],
      { lat: 47.61, lng: -122.33 },
      { maxZoom: 16, maxTiles: 60 },
    );
    expect(plan.maxZoom).toBeLessThan(16);
    expect(plan.urls.length).toBeLessThanOrEqual(60);
  });

  it("spreads tiles across a source's servers like MapLibre", () => {
    const plan = planAreaTiles(
      [{ template: "https://a/{z}/{x}/{y}", templates: ["https://a/{z}/{x}/{y}", "https://b/{z}/{x}/{y}"], minzoom: 0, maxzoom: 19 }],
      { lat: 47.61, lng: -122.33 },
      { minZoom: 14, maxZoom: 14 },
    );
    for (const url of plan.urls) {
      const [x, y] = url.split("/").slice(-2).map(Number);
      expect(url.startsWith((x + y) % 2 === 0 ? "https://a/" : "https://b/")).toBe(true);
    }
  });

  it("gives a rough download size", () => {
    expect(describeDownloadSize(20)).toBe("under 1 MB");
    expect(describeDownloadSize(712)).toBe("about 14 MB");
  });
});
