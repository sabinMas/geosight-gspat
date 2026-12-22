import { MAP_TERRAIN_PITCH, MAP_TERRAIN_SOURCE } from "@/lib/map-terrain";

describe("3D terrain on the 2D map", () => {
  it("uses the keyless, global Terrarium tiles", () => {
    expect(MAP_TERRAIN_SOURCE.type).toBe("raster-dem");
    expect(MAP_TERRAIN_SOURCE.encoding).toBe("terrarium");
    expect(MAP_TERRAIN_SOURCE.tiles?.[0]).toMatch(/^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/\{z\}\/\{x\}\/\{y\}\.png$/);
    expect(MAP_TERRAIN_SOURCE.maxzoom).toBeLessThanOrEqual(15);
  });

  it("tilts within MapLibre's limit", () => {
    expect(MAP_TERRAIN_PITCH).toBeGreaterThan(0);
    expect(MAP_TERRAIN_PITCH).toBeLessThanOrEqual(85);
  });
});
