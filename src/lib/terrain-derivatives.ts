import { Coordinates, TerrainDerivatives } from "@/types";
import { isLikelyUsCoordinate } from "@/lib/usgs";

/**
 * Compute terrain derivatives (slope, aspect, TRI, relative relief) from a 3x3 DEM grid.
 * Uses the Horn method for slope and aspect calculations.
 *
 * @param coords Center coordinates for the analysis
 * @returns TerrainDerivatives object with computed metrics, or null if insufficient data
 */
const OPENTOPO_URL = "https://api.opentopodata.org/v1";

type ElevationDataset = {
  /** OpenTopoData dataset name. */
  id: "ned10m" | "mapzen";
  source: NonNullable<TerrainDerivatives["source"]>;
  resolutionM: number;
  /** Sample spacing matched to the data, so neighbors are distinct cells. */
  spacingM: number;
};

/** USGS 3DEP 1/3 arc-second (about 10 m) bare-earth, served by OpenTopoData as "ned10m". */
const NED_10M: ElevationDataset = { id: "ned10m", source: "usgs_3dep_10m", resolutionM: 10, spacingM: 10 };
/** Global blend (SRTM, ASTER, national DEMs) at about 30 m. */
const MAPZEN_30M: ElevationDataset = { id: "mapzen", source: "mapzen_30m", resolutionM: 30, spacingM: 30 };

/**
 * Slope, aspect, ruggedness and relief for a spot, from a 3x3 elevation window
 * read in one request. In the US this uses USGS 3DEP 10 m; elsewhere, or where
 * 3DEP has no data, a global 30 m model.
 *
 * Note: the USGS 3DEP image service itself doesn't answer requests from our
 * servers, so 1 m LiDAR slope has to come from the browser (terrain worker).
 */
export async function getTerrainDerivatives(
  coords: Coordinates,
  fetchImpl: typeof fetch = fetch,
): Promise<TerrainDerivatives | null> {
  if (isLikelyUsCoordinate(coords)) {
    const fromNed = await readWindow(coords, NED_10M, fetchImpl);
    if (fromNed) return fromNed;
    // OpenTopoData's public API allows about one request per second.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
  }
  return readWindow(coords, MAPZEN_30M, fetchImpl);
}

async function readWindow(
  coords: Coordinates,
  dataset: ElevationDataset,
  fetchImpl: typeof fetch,
): Promise<TerrainDerivatives | null> {
  const positions = generateGrid3x3(coords, dataset.spacingM);
  const locations = positions.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join("|");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const response = await fetchImpl(`${OPENTOPO_URL}/${dataset.id}?locations=${locations}`, {
      signal: controller.signal,
      next: { revalidate: 60 * 60 * 24 * 7 },
    } as RequestInit);
    if (!response.ok) {
      console.warn(`[terrain] ${dataset.id} window returned ${response.status}`);
      return null;
    }
    const data = (await response.json()) as { results?: Array<{ elevation?: number | null }> };
    const dem = positions.map((_, i) => {
      const value = data.results?.[i]?.elevation;
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    });
    return deriveFromWindow(dem, dataset.spacingM, {
      source: dataset.source,
      resolutionM: dataset.resolutionM,
    });
  } catch (error) {
    console.warn(`[terrain] ${dataset.id} window failed`, error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function deriveFromWindow(
  dem: (number | null)[],
  spacingM: number,
  meta: Pick<TerrainDerivatives, "source" | "resolutionM">,
): TerrainDerivatives | null {
  const validCount = dem.filter((el) => el !== null).length;
  // The center must be valid, and we need most of the neighbors.
  if (validCount < 5 || dem[4] === null || dem[4] === undefined) return null;

  const { slopeDegrees, aspectDegrees } = computeSlopeAspect(dem, spacingM);
  return {
    slopeDegrees: slopeDegrees ?? null,
    aspectDegrees: aspectDegrees ?? null,
    terrainRuggednessIndex: computeTRI(dem),
    relativeReliefM: computeRelativeRelief(dem),
    centerElevationM: dem[4],
    sampleSpacingM: spacingM,
    ...meta,
  };
}

/**
 * Generate 3x3 grid of coordinates centered on the input point.
 * Spacing is approximate based on degrees (1 degree ≈ 111 km).
 */
export function generateGrid3x3(center: Coordinates, spacingMeters: number): Coordinates[] {
  // 1 degree of latitude is about 111 km; a degree of longitude shrinks with cos(latitude),
  // so the east-west step is widened to keep the cells square on the ground.
  const latStep = spacingMeters / 111_000;
  const lngStep = spacingMeters / (111_000 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));

  // Row 0 is the north row so the layout matches Horn's [0][1][2] / [3][4][5] / [6][7][8].
  const grid: Coordinates[] = [];
  for (let dy = 1; dy >= -1; dy--) {
    for (let dx = -1; dx <= 1; dx++) {
      grid.push({
        lat: center.lat + dy * latStep,
        lng: center.lng + dx * lngStep,
      });
    }
  }
  return grid;
}

/**
 * Compute slope (degrees) and aspect (degrees from north) using Horn's method.
 * Dem array layout: [0][1][2], [3][4][5], [6][7][8] where [4] is center
 */
function computeSlopeAspect(
  dem: (number | null)[],
  cellSizeMeters: number,
): { slopeDegrees: number | null; aspectDegrees: number | null } {
  // Check for missing data in the 3x3 window
  if (dem.some((el) => el === null)) {
    return { slopeDegrees: null, aspectDegrees: null };
  }

  const dem0 = dem[0] as number;
  const dem1 = dem[1] as number;
  const dem2 = dem[2] as number;
  const dem3 = dem[3] as number;
  const dem5 = dem[5] as number;
  const dem6 = dem[6] as number;
  const dem7 = dem[7] as number;
  const dem8 = dem[8] as number;

  // Horn's method for slope and aspect
  // Compute gradients
  const x =
    (dem2 + 2 * dem5 + dem8 - dem0 - 2 * dem3 - dem6) / (8 * cellSizeMeters);
  const y =
    (dem6 + 2 * dem7 + dem8 - dem0 - 2 * dem1 - dem2) / (8 * cellSizeMeters);

  // Slope in degrees
  const slopeDegrees = Math.atan(Math.sqrt(x * x + y * y)) * (180 / Math.PI);

  // Aspect: the compass direction the slope faces (downhill), degrees clockwise from north.
  // Row 0 is north, so x is the rise toward the east and y is the rise toward the south;
  // downhill points along (-x east, +y north).
  let aspectDegrees = Math.atan2(-x, y) * (180 / Math.PI);
  if (aspectDegrees < 0) {
    aspectDegrees += 360;
  }

  return { slopeDegrees, aspectDegrees };
}

/**
 * Compute Terrain Ruggedness Index (TRI).
 * TRI is the mean absolute difference between the center cell and its 8 neighbors.
 */
function computeTRI(dem: (number | null)[]): number | null {
  if (dem[4] === null) {
    return null;
  }

  const center = dem[4];
  let sumAbsDiff = 0;
  let validCount = 0;

  // Sum absolute differences for all neighbors (indices 0,1,2,3,5,6,7,8)
  const neighborIndices = [0, 1, 2, 3, 5, 6, 7, 8];
  for (const i of neighborIndices) {
    if (dem[i] !== null) {
      sumAbsDiff += Math.abs((dem[i] as number) - center);
      validCount++;
    }
  }

  if (validCount < 4) {
    // Not enough valid neighbors
    return null;
  }

  return sumAbsDiff / validCount;
}

/**
 * Compute relative relief (max - min elevation in 3x3 window).
 */
function computeRelativeRelief(dem: (number | null)[]): number | null {
  const validElevations = dem.filter((el): el is number => el !== null);
  if (validElevations.length < 3) {
    return null;
  }

  const max = Math.max(...validElevations);
  const min = Math.min(...validElevations);
  return max - min;
}
