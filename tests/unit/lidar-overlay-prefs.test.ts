import {
  DEFAULT_LIDAR_OVERLAYS,
  orderedOverlays,
  parseStoredLidarOverlays,
} from "@/lib/lidar-overlay-prefs";
import {
  LIDAR_OVERLAYS,
  lidarCesiumTileUrl,
  lidarTileUrl,
  overlayCesiumTileUrl,
  overlayTileUrl,
} from "@/lib/map-layers";

describe("parseStoredLidarOverlays", () => {
  it("uses the default when nothing is saved", () => {
    expect(parseStoredLidarOverlays(null)).toEqual(DEFAULT_LIDAR_OVERLAYS);
  });

  it("keeps known overlays and drops unknown ones", () => {
    expect(parseStoredLidarOverlays('["slope","bogus","contours"]')).toEqual(["slope", "contours"]);
  });

  it("keeps an empty choice empty", () => {
    expect(parseStoredLidarOverlays("[]")).toEqual([]);
  });

  it("falls back on broken JSON or a non-list", () => {
    expect(parseStoredLidarOverlays("{")).toEqual(DEFAULT_LIDAR_OVERLAYS);
    expect(parseStoredLidarOverlays('{"slope":true}')).toEqual(DEFAULT_LIDAR_OVERLAYS);
  });
});

describe("orderedOverlays", () => {
  it("draws hillshade under slope under contours whatever order they were turned on", () => {
    expect(orderedOverlays(["contours", "hillshade", "slope"])).toEqual([
      "hillshade",
      "slope",
      "contours",
    ]);
  });
});

describe("lidarCesiumTileUrl", () => {
  it("asks 3DEP for the same rendering as the 2D tiles, with Cesium's tile tags", () => {
    const url = lidarCesiumTileUrl("Slope Map");
    expect(url).toContain("bbox={westProjected},{southProjected},{eastProjected},{northProjected}");
    expect(url).toContain("size={width},{height}");
    expect(url).toContain("bboxSR=3857&imageSR=3857");
    const rule = encodeURIComponent(JSON.stringify({ rasterFunction: "Slope Map" }));
    expect(url).toContain(`renderingRule=${rule}`);
    expect(lidarTileUrl("Slope Map")).toContain(`renderingRule=${rule}`);
    expect(url.split("?")[0]).toBe(lidarTileUrl("Slope Map").split("?")[0]);
  });
});

describe("1 m LiDAR coverage overlay", () => {
  const coverage = LIDAR_OVERLAYS.find((overlay) => overlay.id === "coverage");

  it("is offered beside the bare-earth layers and draws from state-wide zoom", () => {
    expect(coverage?.kind).toBe("coverage");
    expect(coverage?.minZoom).toBeLessThan(6);
    expect(parseStoredLidarOverlays('["coverage"]')).toEqual(["coverage"]);
  });

  it("asks the 3DEP index for the 1 meter footprints in 2D and 3D", () => {
    if (!coverage) throw new Error("coverage overlay missing");
    const flat = overlayTileUrl(coverage);
    const globe = overlayCesiumTileUrl(coverage);
    for (const url of [flat, globe]) {
      expect(url).toContain("3DEPElevationIndex/MapServer/export");
      expect(url).toContain("layers=show:1");
      expect(url).toContain("transparent=true");
    }
    expect(flat).toContain("bbox={bbox-epsg-3857}");
    expect(globe).toContain("bbox={westProjected},{southProjected},{eastProjected},{northProjected}");
  });

  it("leaves the bare-earth layers on the elevation service", () => {
    const hillshade = LIDAR_OVERLAYS.find((overlay) => overlay.id === "hillshade");
    if (!hillshade) throw new Error("hillshade overlay missing");
    expect(overlayTileUrl(hillshade)).toBe(lidarTileUrl(hillshade.rasterFunction));
    expect(overlayCesiumTileUrl(hillshade)).toBe(lidarCesiumTileUrl(hillshade.rasterFunction));
  });
});
