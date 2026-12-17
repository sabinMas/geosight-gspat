import {
  buildIdentifyUrl,
  buildSamplesUrl,
  formatResolution,
  lidarTerrainFrom,
  mergeLidarTerrain,
  parseIdentify,
  parseSamples,
} from "@/lib/lidar-terrain";
import { generateGrid3x3 } from "@/lib/terrain-derivatives";
import type { GeodataResult } from "@/types";

const identify = {
  value: "512.3",
  catalogItems: {
    features: [
      { attributes: { Resolution_X: 10, ProductName: "USGS 1/3 arc-second", AcquisitionDate: null } },
      { attributes: { Resolution_X: 1, ProductName: "USGS 1 Meter 10 x59y526 WA_KingCounty_2016", AcquisitionDate: 1459468800000 } },
    ],
  },
  catalogItemVisibilities: [1, 1],
};

// A plane rising 1 m per 3 m to the east: about 18.4 degrees, facing west.
function planeSamples() {
  const values = [0, 1, 2, 0, 1, 2, 0, 1, 2].map((v) => 500 + v);
  return { samples: values.map((value, locationId) => ({ locationId, value: String(value) })) };
}

describe("1 m LiDAR terrain", () => {
  it("asks 3DEP for nine samples and the catalog under the spot", () => {
    const grid = generateGrid3x3({ lat: 47.38, lng: -121.7 }, 3);
    expect(buildSamplesUrl(grid)).toContain("getSamples?");
    expect(decodeURIComponent(buildSamplesUrl(grid))).toContain("esriGeometryMultipoint");
    expect(buildIdentifyUrl({ lat: 47.38, lng: -121.7 })).toContain("returnCatalogItems=true");
  });

  it("reads samples by location and drops missing data", () => {
    const parsed = parseSamples(
      { samples: [{ locationId: 2, value: "10.5" }, { locationId: 0, value: "-3.4e38" }, { locationId: 1, value: "NoData" }] },
      3,
    );
    expect(parsed).toEqual([null, null, 10.5]);
    expect(parseSamples({ error: { code: 400 } }, 2)).toEqual([null, null]);
  });

  it("picks the finest dataset and its survey year", () => {
    expect(parseIdentify(identify)).toEqual({
      resolutionM: 1,
      surveyYear: 2016,
      surveyName: "USGS 1 Meter 10 x59y526 WA_KingCounty_2016",
    });
    expect(parseIdentify({})).toBeNull();
  });

  it("computes slope in meters and skips spots without LiDAR", () => {
    const lidar = lidarTerrainFrom(planeSamples(), identify);
    expect(lidar?.source).toBe("usgs_3dep_lidar");
    expect(lidar?.slopeDegrees).toBeCloseTo(18.43, 1);
    expect(lidar?.surveyYear).toBe(2016);

    const tenMeterOnly = { ...identify, catalogItems: { features: [identify.catalogItems.features[0]] }, catalogItemVisibilities: [1] };
    expect(lidarTerrainFrom(planeSamples(), tenMeterOnly)).toBeNull();
  });

  it("keeps 10 m numbers that LiDAR lacks and labels the source", () => {
    const base = {
      terrainDerivatives: { slopeDegrees: 12, aspectDegrees: 90, terrainRuggednessIndex: 4, relativeReliefM: 8, source: "usgs_3dep_10m" },
      sources: { terrainDerivatives: { id: "t", label: "Terrain", provider: "OpenTopoData", status: "live", lastUpdated: null, freshness: "", coverage: "", confidence: "" } },
    } as unknown as GeodataResult;
    const merged = mergeLidarTerrain(base, {
      slopeDegrees: 20, aspectDegrees: null, terrainRuggednessIndex: null, relativeReliefM: null,
      source: "usgs_3dep_lidar", resolutionM: 1, surveyYear: 2016,
    });
    expect(merged.terrainDerivatives?.slopeDegrees).toBe(20);
    expect(merged.terrainDerivatives?.aspectDegrees).toBe(90);
    expect(merged.sources.terrainDerivatives?.freshness).toContain("1 m LiDAR, flown 2016");
    expect(formatResolution(0.5)).toBe("0.5 m");
  });
});
