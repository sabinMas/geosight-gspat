import {
  buildCatalogQueryUrl,
  buildElevationImageUrl,
  describeSpotSurvey,
  fetchLidarTerrain,
  formatResolution,
  lidarTerrainFrom,
  mergeLidarTerrain,
  parseCatalog,
  parseFloat32Tiff,
} from "@/lib/lidar-terrain";
import type { GeodataResult } from "@/types";

// Trimmed from real 3DEP catalog records near Chester Morse Lake, WA.
const catalog = {
  features: [
    {
      attributes: {
        OBJECTID: 48142, Name: "WA_KingCounty_2021_B21", LowPS: 1, Category: 1,
        AcquisitionDate: 1625788800000, StartDate: 20210401, EndDate: "20210907",
      },
    },
    { attributes: { OBJECTID: 5407, Name: "n48w122", LowPS: 10.307360350155633, Category: 1, StartDate: 19520101, EndDate: "20210907" } },
    { attributes: { OBJECTID: 333, Name: "n48w122", LowPS: 30.92, Category: 1, StartDate: 19520101, EndDate: "20210907" } },
  ],
};
const tenMeterOnly = { features: catalog.features.slice(1) };

/** Minimal uncompressed Float32 TIFF writer for tests. */
function tiff(values: number[], width: number, height: number, opts: { bigEndian?: boolean; tiled?: boolean } = {}) {
  const le = !opts.bigEndian;
  const entries: Array<[number, number, number, number]> = []; // tag, type, count, value-or-offset
  const dataOffset = 8;
  const dataBytes = values.length * 4;
  const ifdOffset = dataOffset + dataBytes;
  entries.push([256, 3, 1, width], [257, 3, 1, height], [258, 3, 1, 32], [259, 3, 1, 1], [277, 3, 1, 1], [339, 3, 1, 3]);
  if (opts.tiled) entries.push([322, 3, 1, width], [323, 3, 1, height], [324, 4, 1, dataOffset]);
  else entries.push([273, 4, 1, dataOffset], [278, 3, 1, height]);
  entries.sort((a, b) => a[0] - b[0]);
  const buffer = new ArrayBuffer(ifdOffset + 2 + entries.length * 12 + 4);
  const view = new DataView(buffer);
  view.setUint16(0, le ? 0x4949 : 0x4d4d, false);
  view.setUint16(2, 42, le);
  view.setUint32(4, ifdOffset, le);
  values.forEach((v, i) => view.setFloat32(dataOffset + i * 4, v, le));
  view.setUint16(ifdOffset, entries.length, le);
  entries.forEach(([tag, type, count, value], i) => {
    const at = ifdOffset + 2 + i * 12;
    view.setUint16(at, tag, le);
    view.setUint16(at + 2, type, le);
    view.setUint32(at + 4, count, le);
    if (type === 3) view.setUint16(at + 8, value, le);
    else view.setUint32(at + 8, value, le);
  });
  return buffer;
}

// A plane rising 1 m per 3 m to the east: about 18.4 degrees, facing west.
const plane = [0, 1, 2, 0, 1, 2, 0, 1, 2].map((v) => 500 + v);

describe("1 m LiDAR terrain", () => {
  it("asks 3DEP for a 3x3 elevation image 3 m apart on the ground", () => {
    const url = new URL(buildElevationImageUrl({ lat: 60, lng: 0 }));
    expect(url.pathname).toMatch(/exportImage$/);
    expect(url.searchParams.get("size")).toBe("3,3");
    expect(url.searchParams.get("format")).toBe("tiff");
    const [xmin, , xmax] = url.searchParams.get("bbox")!.split(",").map(Number);
    // At 60 degrees, 3 m on the ground is 6 m in Web Mercator, so 3 cells span 18.
    expect(xmax - xmin).toBeCloseTo(18, 1);
    expect(new URL(buildCatalogQueryUrl({ lat: 47, lng: -121 })).searchParams.get("where")).toBe("Category = 1");
  });

  it("reads Float32 TIFFs in either byte order, in strips or tiles", () => {
    expect(parseFloat32Tiff(tiff(plane, 3, 3))?.values).toEqual(plane);
    expect(parseFloat32Tiff(tiff(plane, 3, 3, { bigEndian: true, tiled: true }))?.values).toEqual(plane);
    const withGap = parseFloat32Tiff(tiff([1, -9999, 3, 4], 2, 2));
    expect(withGap?.values).toEqual([1, null, 3, 4]);
    expect(parseFloat32Tiff(new TextEncoder().encode('{"error":{"code":500}}').buffer)).toBeNull();
  });

  it("picks the finest survey and reads its year from the project name", () => {
    expect(parseCatalog(catalog)).toEqual({ resolutionM: 1, surveyYear: 2021, surveyName: "WA_KingCounty_2021_B21" });
    expect(parseCatalog({})).toBeNull();
    const noYearName = { features: [{ attributes: { OBJECTID: 1, Name: "tile_x59y525", LowPS: 1, Category: 1, EndDate: "20190907" } }] };
    expect(parseCatalog(noYearName)?.surveyYear).toBe(2019);
  });

  it("computes slope in meters and skips spots without LiDAR", () => {
    const lidar = lidarTerrainFrom(plane, catalog);
    expect(lidar?.source).toBe("usgs_3dep_lidar");
    expect(lidar?.slopeDegrees).toBeCloseTo(18.43, 1);
    expect(lidar?.surveyYear).toBe(2021);
    expect(lidarTerrainFrom(plane, tenMeterOnly)).toBeNull();
    expect(lidarTerrainFrom(null, catalog)).toBeNull();
    // Flat LiDAR water reads as 0 degrees.
    expect(lidarTerrainFrom(Array(9).fill(477.01), catalog)?.slopeDegrees).toBe(0);
  });

  it("keeps 10 m numbers that LiDAR lacks and labels the source", () => {
    const base = {
      terrainDerivatives: { slopeDegrees: 12, aspectDegrees: 90, terrainRuggednessIndex: 4, relativeReliefM: 8, source: "usgs_3dep_10m" },
      sources: { terrainDerivatives: { id: "t", label: "Terrain", provider: "OpenTopoData", status: "live", lastUpdated: null, freshness: "", coverage: "", confidence: "" } },
    } as unknown as GeodataResult;
    const merged = mergeLidarTerrain(base, {
      slopeDegrees: 20, aspectDegrees: null, terrainRuggednessIndex: null, relativeReliefM: null,
      source: "usgs_3dep_lidar", resolutionM: 1, surveyYear: 2021,
    });
    expect(merged.terrainDerivatives?.slopeDegrees).toBe(20);
    expect(merged.terrainDerivatives?.aspectDegrees).toBe(90);
    expect(merged.sources.terrainDerivatives?.freshness).toContain("1 m LiDAR, flown 2021");
    expect(formatResolution(0.5)).toBe("0.5 m");

    const flat = mergeLidarTerrain(base, {
      slopeDegrees: 0, aspectDegrees: null, terrainRuggednessIndex: 0, relativeReliefM: 0,
      source: "usgs_3dep_lidar", resolutionM: 1, surveyYear: 2021,
    });
    expect(flat.terrainDerivatives?.aspectDegrees).toBeNull();
  });
});

describe("describeSpotSurvey", () => {
  const lidar = {
    slopeDegrees: 12, aspectDegrees: 270, terrainRuggednessIndex: 1, relativeReliefM: 2,
    source: "usgs_3dep_lidar" as const, resolutionM: 1, surveyYear: 2021,
  };
  const tenMeter = { ...lidar, source: "usgs_3dep_10m" as const, resolutionM: 10, surveyYear: null };

  it("names the resolution and survey year of LiDAR under the spot", () => {
    expect(describeSpotSurvey(lidar, "lidar")).toBe("1 m LiDAR, flown 2021");
    expect(describeSpotSurvey({ ...lidar, surveyYear: null }, "lidar")).toBe("1 m LiDAR, survey year not listed");
  });

  it("says when it is still checking or found none", () => {
    expect(describeSpotSurvey(tenMeter, "checking")).toBe("Checking for 1 m LiDAR here");
    expect(describeSpotSurvey(tenMeter, "none")).toBe("About 10 m elevation, no 1 m LiDAR found here");
    expect(describeSpotSurvey(null, "none")).toBe("No 1 m LiDAR found here");
  });

  it("doesn't call it a no when USGS didn't answer", () => {
    expect(describeSpotSurvey(tenMeter, "failed")).toBe("Couldn't reach USGS to check for LiDAR");
    expect(describeSpotSurvey(null, "failed")).toBe("Couldn't reach USGS to check for LiDAR");
  });

  it("says nothing when the check isn't known", () => {
    expect(describeSpotSurvey(tenMeter, "unknown")).toBeNull();
    expect(describeSpotSurvey(null, "lidar")).toBeNull();
  });
});

describe("fetchLidarTerrain", () => {
  const spot = { lat: 47.38, lng: -121.69 };
  const realFetch = global.fetch;
  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const answer = (image: () => Response | Promise<Response>, query: () => Response | Promise<Response>) => {
    const mock = jest.fn(async (url: RequestInfo | URL) => (String(url).includes("/exportImage") ? image() : query()));
    global.fetch = mock as unknown as typeof fetch;
    return mock;
  };
  const goodImage = () => new Response(tiff(plane, 3, 3));
  const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
  const timeout = () => Promise.reject(new Error("timed out"));

  it("finds LiDAR, or says none only when the USGS catalog answered", async () => {
    answer(goodImage, json(catalog));
    await expect(fetchLidarTerrain(spot)).resolves.toMatchObject({ status: "lidar", terrain: { surveyYear: 2021 } });
    answer(goodImage, json(tenMeterOnly));
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "none" });
    answer(timeout, json({ features: [] }));
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "none" });
  });

  it("reports a failed check when USGS times out or errors", async () => {
    answer(timeout, timeout);
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "failed" });
    answer(goodImage, json({}, 503));
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "failed" });
    // ArcGIS puts its own errors in a 200.
    answer(goodImage, json({ error: { code: 500, message: "Error performing query operation" } }));
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "failed" });
    // The catalog lists LiDAR here but the elevation never came.
    answer(timeout, json(catalog));
    await expect(fetchLidarTerrain(spot)).resolves.toEqual({ status: "failed" });
  });

  it("doesn't ask USGS about Banff", async () => {
    const mock = answer(goodImage, json(catalog));
    await expect(fetchLidarTerrain({ lat: 51.18, lng: -115.57 })).resolves.toEqual({ status: "none" });
    expect(mock).not.toHaveBeenCalled();
  });
});
