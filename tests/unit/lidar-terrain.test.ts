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

// Trimmed from a real 3DEP identify answer at Chester Morse Lake, WA.
const identify = {
  value: "477.013",
  properties: { Values: ["477.571", "477.013", "477.013", "477.013"] },
  catalogItems: {
    features: [
      { attributes: { OBJECTID: 145255, Name: "Ov_i02_L01_R0000005E_C00000010.tif", LowPS: 75, Category: 2, AcquisitionDate: null } },
      {
        attributes: {
          OBJECTID: 48142, Name: "WA_KingCounty_2021_B21", LowPS: 1, Category: 1, ProductName: "USGS_3DEP",
          AcquisitionDate: 1625788800000, Resolution_X: null, StartDate: 20210401, EndDate: "20210907",
          title: "USGS 1 Meter 10 x59y525 WA_KingCounty_2021_B21",
        },
      },
      {
        attributes: {
          OBJECTID: 5407, Name: "n48w122", LowPS: 10.307360350155633, Category: 1, AcquisitionDate: 1625788800000,
          Resolution_X: "9.25925926922017E-05", StartDate: 19520101, EndDate: "20210907",
        },
      },
      { attributes: { OBJECTID: 333, Name: "n48w122", LowPS: 30.92, Category: 1, StartDate: 19520101, EndDate: "20210907" } },
    ],
  },
  catalogItemVisibilities: [1, 0, 0, 0],
};

// A plane rising 1 m per 3 m to the east: about 18.4 degrees, facing west.
function planeSamples(resolution = 1, rasterId = 48142) {
  const values = [0, 1, 2, 0, 1, 2, 0, 1, 2].map((v) => 500 + v);
  return {
    samples: values.map((value, locationId) => ({ locationId, value: String(value), rasterId, resolution })),
  };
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

  it("skips overview pyramids and reads the survey year from the project name", () => {
    expect(parseIdentify(identify)).toEqual({
      resolutionM: 1,
      surveyYear: 2021,
      surveyName: "WA_KingCounty_2021_B21",
    });
    // Matching the sample's raster wins over the finest dataset.
    expect(parseIdentify(identify, 5407)?.surveyYear).toBe(2021);
    expect(parseIdentify(identify, 5407)?.resolutionM).toBeCloseTo(10.3, 1);
    expect(parseIdentify({})).toBeNull();
  });

  it("reads yyyymmdd dates when the name has no year", () => {
    const noYearName = {
      catalogItems: { features: [{ attributes: { OBJECTID: 1, Name: "tile_x59y525", LowPS: 1, Category: 1, EndDate: "20190907" } }] },
    };
    expect(parseIdentify(noYearName)?.surveyYear).toBe(2019);
  });

  it("computes slope in meters and skips spots without LiDAR", () => {
    const lidar = lidarTerrainFrom(planeSamples(), identify);
    expect(lidar?.source).toBe("usgs_3dep_lidar");
    expect(lidar?.slopeDegrees).toBeCloseTo(18.43, 1);
    expect(lidar?.surveyYear).toBe(2021);
    expect(lidar?.resolutionM).toBe(1);

    expect(lidarTerrainFrom(planeSamples(10.3, 5407), identify)).toBeNull();
    // Flat LiDAR water reads as 0 degrees.
    const lake = { samples: Array.from({ length: 9 }, (_, locationId) => ({ locationId, value: "477.01", rasterId: 48142, resolution: 1 })) };
    expect(lidarTerrainFrom(lake, identify)?.slopeDegrees).toBe(0);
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
