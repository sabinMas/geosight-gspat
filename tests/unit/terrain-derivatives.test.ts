import {
  deriveFromWindow,
  generateGrid3x3,
  getTerrainDerivatives,
} from "@/lib/terrain-derivatives";

// Windows are laid out north row first: [NW, N, NE, W, C, E, SW, S, SE].
const risingEast = [0, 10, 20, 0, 10, 20, 0, 10, 20];
const risingNorth = [20, 20, 20, 10, 10, 10, 0, 0, 0];

describe("terrain derivatives", () => {
  it("measures slope from the rise over the run", () => {
    const result = deriveFromWindow(risingEast, 10, { source: "usgs_3dep_10m", resolutionM: 10 });
    expect(result?.slopeDegrees).toBeCloseTo(45, 5);
  });

  it("reports the direction the slope faces, downhill", () => {
    expect(deriveFromWindow(risingEast, 10, {})?.aspectDegrees).toBeCloseTo(270, 5);
    expect(deriveFromWindow(risingNorth, 10, {})?.aspectDegrees).toBeCloseTo(180, 5);
  });

  it("keeps grid cells square on the ground at high latitude", () => {
    const grid = generateGrid3x3({ lat: 60, lng: -150 }, 10);
    const latStepM = (grid[0].lat - grid[3].lat) * 111_000;
    const lngStepM = (grid[5].lng - grid[4].lng) * 111_000 * Math.cos((60 * Math.PI) / 180);
    expect(latStepM).toBeCloseTo(10, 3);
    expect(lngStepM).toBeCloseTo(10, 3);
    expect(grid[0].lat).toBeGreaterThan(grid[6].lat);
  });

  it("needs the center point", () => {
    expect(deriveFromWindow([1, 1, 1, 1, null, 1, 1, 1, 1], 10, {})).toBeNull();
  });

  it("reads a 3DEP 10 m window in one request in the US", async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ results: risingNorth.map((value) => ({ elevation: 1600 + value })) }),
    })) as unknown as typeof fetch;
    const result = await getTerrainDerivatives({ lat: 46.7867, lng: -121.7353 }, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String((fetchImpl as jest.Mock).mock.calls[0][0])).toContain("/ned10m?locations=");
    expect(result?.source).toBe("usgs_3dep_10m");
    expect(result?.aspectDegrees).toBeCloseTo(180, 5);
    expect(result?.slopeDegrees).toBeCloseTo(45, 5);
  });

  it("uses the global 30 m model outside the US", async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ results: risingEast.map((value) => ({ elevation: 300 + value * 3 })) }),
    })) as unknown as typeof fetch;
    const result = await getTerrainDerivatives({ lat: -13.16, lng: -72.54 }, fetchImpl);
    expect(String((fetchImpl as jest.Mock).mock.calls[0][0])).toContain("/mapzen?locations=");
    expect(result?.source).toBe("mapzen_30m");
    expect(result?.slopeDegrees).toBeCloseTo(45, 5);
  });

  it("returns nothing when the window has no data", async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ results: Array.from({ length: 9 }, () => ({ elevation: null })) }),
    })) as unknown as typeof fetch;
    expect(await getTerrainDerivatives({ lat: -13.16, lng: -72.54 }, fetchImpl)).toBeNull();
  });
});
