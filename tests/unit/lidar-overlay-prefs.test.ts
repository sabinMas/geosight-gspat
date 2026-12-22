import {
  DEFAULT_LIDAR_OVERLAYS,
  orderedOverlays,
  parseStoredLidarOverlays,
} from "@/lib/lidar-overlay-prefs";
import { lidarCesiumTileUrl, lidarTileUrl } from "@/lib/map-layers";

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
