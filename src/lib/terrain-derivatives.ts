import { Coordinates, TerrainDerivatives } from "@/types";
import { fetchElevation, isLikelyUsCoordinate } from "@/lib/usgs";

/**
 * Compute terrain derivatives (slope, aspect, TRI, relative relief) from a 3x3 DEM grid.
 * Uses the Horn method for slope and aspect calculations.
 *
 * @param coords Center coordinates for the analysis
 * @returns TerrainDerivatives object with computed metrics, or null if insufficient data
 */
const THREEDEP_SAMPLES_URL =
  "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples";
/** 3DEP sample spacing: 10 m reads the slope you'd stand on, not a 90 m average. */
const THREEDEP_SPACING_M = 10;
const SRTM_SPACING_M = 90;

/**
 * Slope, aspect, ruggedness and relief for a spot.
 *
 * In the US this reads a 3x3 window from USGS 3DEP (bare-earth, 1 m LiDAR where
 * it exists, 10 m elsewhere) in one request. Everywhere else, or if 3DEP fails,
 * it falls back to SRTM 90 m point lookups.
 */
export async function getTerrainDerivatives(coords: Coordinates): Promise<TerrainDerivatives | null> {
  if (isLikelyUsCoordinate(coords)) {
    const fromThreeDep = await getThreeDepDerivatives(coords).catch((error: unknown) => {
      console.warn("[terrain] 3DEP slope failed, using SRTM", error instanceof Error ? error.message : error);
      return null;
    });
    if (fromThreeDep) return fromThreeDep;
  }
  return getSrtmDerivatives(coords);
}

export async function getThreeDepDerivatives(
  coords: Coordinates,
  fetchImpl: typeof fetch = fetch,
): Promise<TerrainDerivatives | null> {
  const positions = generateGrid3x3(coords, THREEDEP_SPACING_M);
  const params = new URLSearchParams({
    geometry: JSON.stringify({
      points: positions.map((p) => [p.lng, p.lat]),
      spatialReference: { wkid: 4326 },
    }),
    geometryType: "esriGeometryMultipoint",
    returnFirstValueOnly: "true",
    f: "json",
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchImpl(`${THREEDEP_SAMPLES_URL}?${params.toString()}`, {
      signal: controller.signal,
      next: { revalidate: 60 * 60 * 24 },
    } as RequestInit);
    if (!response.ok) {
      console.warn(`[terrain] 3DEP getSamples returned ${response.status}`);
      return null;
    }
    const data = (await response.json()) as {
      samples?: Array<{ locationId?: number; value?: string | number; resolution?: number }>;
    };
    const dem: (number | null)[] = new Array(9).fill(null);
    let centerResolution: number | null = null;
    for (const sample of data.samples ?? []) {
      const id = sample.locationId;
      if (typeof id !== "number" || id < 0 || id > 8) continue;
      const value = typeof sample.value === "string" ? Number.parseFloat(sample.value) : sample.value;
      // 3DEP returns a large negative NoData value outside coverage.
      dem[id] = typeof value === "number" && Number.isFinite(value) && value > -1000 ? value : null;
      if (id === 4 && typeof sample.resolution === "number") centerResolution = sample.resolution;
    }
    if (!data.samples?.length) {
      console.warn("[terrain] 3DEP getSamples returned no samples", JSON.stringify(data).slice(0, 200));
    }
    return deriveFromWindow(dem, THREEDEP_SPACING_M, {
      source: "usgs_3dep",
      resolutionM: normalizeResolution(centerResolution),
    });
  } finally {
    clearTimeout(timer);
  }
}

/** 3DEP reports resolution in the service's units; turn it into meters. */
function normalizeResolution(value: number | null) {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  // Degrees (geographic tiles) are tiny numbers; meters are 0.5 and up.
  const meters = value < 0.01 ? value * 111_000 : value;
  return Math.round(meters * 10) / 10;
}

async function getSrtmDerivatives(coords: Coordinates): Promise<TerrainDerivatives | null> {
  try {
    const positions = generateGrid3x3(coords, SRTM_SPACING_M);
    const elevations = await Promise.all(positions.map((pos) => fetchElevation(pos).catch(() => null)));
    return deriveFromWindow(elevations, SRTM_SPACING_M, { source: "srtm_90m", resolutionM: 90 });
  } catch {
    return null;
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
