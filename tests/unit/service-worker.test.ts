/**
 * Routing rules in public/sw.js: which requests the service worker caches,
 * and which it leaves to the network.
 */
export {};

type RouteFor = (request: { method: string; url: string; mode?: string }, origin: string) => string | null;

const ORIGIN = "https://geosight-gspat.vercel.app";

function loadRouteFor(): RouteFor {
  const fakeSelf: Record<string, unknown> = {
    addEventListener: () => undefined,
    location: { origin: ORIGIN },
  };
  (globalThis as unknown as { self: unknown }).self = fakeSelf;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("../../public/sw.js");
  });
  return fakeSelf.__geosightRouteFor as RouteFor;
}

const routeFor = loadRouteFor();
const get = (url: string, mode = "cors") => routeFor({ method: "GET", url, mode }, ORIGIN);

describe("service worker routing", () => {
  it("serves pages network first with a saved copy", () => {
    expect(get(`${ORIGIN}/explore?lat=47&lng=-121`, "navigate")).toBe("page");
    expect(get(`${ORIGIN}/`, "navigate")).toBe("page");
  });

  it("keeps app code and icons", () => {
    expect(get(`${ORIGIN}/_next/static/chunks/app/page-abc123.js`)).toBe("static");
    expect(get(`${ORIGIN}/icons/icon-192.png`)).toBe("static");
  });

  it("never caches API calls or page data", () => {
    expect(get(`${ORIGIN}/api/geodata?lat=47&lng=-121`)).toBeNull();
    expect(get(`${ORIGIN}/explore?_rsc=1abc`)).toBeNull();
    expect(routeFor({ method: "POST", url: `${ORIGIN}/api/agents/geo-analyst` }, ORIGIN)).toBeNull();
  });

  it("keeps map tiles but refreshes map styles", () => {
    expect(
      get("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/1400/700"),
    ).toBe("tile");
    expect(
      get(
        "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=1,2,3,4",
      ),
    ).toBe("tile");
    expect(get("https://tiles.openfreemap.org/styles/liberty")).toBe("style");
    expect(get("https://tiles.openfreemap.org/planet/20250101_001001_pt/12/700/1400.pbf")).toBe("tile");
  });

  it("leaves other sites and Cesium files alone", () => {
    expect(get("https://api.open-meteo.com/v1/forecast?latitude=47")).toBeNull();
    expect(get(`${ORIGIN}/cesium/Workers/createVerticesFromHeightmap.js`)).toBeNull();
  });
});
