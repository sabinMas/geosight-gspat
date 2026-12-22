import { buildGpx, escapeXml, gpxFilename, spotLink, spotShareText } from "@/lib/gpx";

describe("GPX waypoints and spot links", () => {
  it("escapes XML characters in names", () => {
    expect(escapeXml(`Tom & Jerry's <camp>`)).toBe("Tom &amp; Jerry&apos;s &lt;camp&gt;");
  });

  it("writes one waypoint per spot with elevation when known", () => {
    const gpx = buildGpx(
      [
        { lat: 46.87, lng: -121.52, name: "Chinook Pass", elevationM: 1662.4, description: "Saddle" },
        { lat: 47.1, lng: -121.9, name: "No elevation" },
      ],
      "Scouting",
      new Date("2026-12-22T00:00:00Z"),
    );
    expect(gpx).toContain('<gpx version="1.1" creator="GeoSight" xmlns="http://www.topografix.com/GPX/1/1">');
    expect(gpx).toContain('<wpt lat="46.870000" lon="-121.520000">');
    expect(gpx).toContain("<ele>1662.4</ele>");
    expect(gpx).toContain("<desc>Saddle</desc>");
    expect(gpx).toContain("<time>2026-12-22T00:00:00.000Z</time>");
    expect(gpx.match(/<wpt /g)).toHaveLength(2);
    expect(gpx.match(/<ele>/g)).toHaveLength(1);
  });

  it("makes safe file names", () => {
    expect(gpxFilename("Chinook Pass, WA")).toBe("chinook-pass-wa.gpx");
    expect(gpxFilename("  ")).toBe("geosight-spot.gpx");
  });

  it("builds a link that opens the spot", () => {
    expect(spotLink("https://geosight-gspat.vercel.app/", { lat: 46.87, lng: -121.52 }, "Chinook Pass")).toBe(
      "https://geosight-gspat.vercel.app/explore?lat=46.870000&lng=-121.520000&location=Chinook+Pass",
    );
    expect(spotShareText({ lat: 46.87, lng: -121.52 })).toBe("46.87000, -121.52000");
    expect(spotShareText({ lat: 46.87, lng: -121.52 }, "Chinook Pass")).toBe("Chinook Pass (46.87000, -121.52000)");
  });
});
