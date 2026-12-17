import type { Coordinates, GeodataResult, TerrainDerivatives } from "@/types";
import { fetchWithTimeout } from "@/lib/network";
import { isInsideUs3depBounds } from "@/lib/map-layers";
import { deriveFromWindow, generateGrid3x3 } from "@/lib/terrain-derivatives";

/**
 * 1 m LiDAR slope for a spot, read from this device.
 *
 * The USGS 3DEP image service doesn't answer our servers, so the brief starts
 * with 10 m slope and this swaps in LiDAR numbers where 3DEP has them. Slope is
 * computed here from a 3x3 window of elevation samples in true meters, the same
 * way as the 10 m path, so the projection of the service doesn't skew it.
 */

const IMAGE_SERVER = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer";

/** 3 m between samples smooths 1 m noise while staying well under 10 m. */
export const LIDAR_SAMPLE_SPACING_M = 3;
/** Anything coarser than this isn't LiDAR, so the 10 m numbers stay. */
export const MAX_LIDAR_RESOLUTION_M = 3;
const REQUEST_TIMEOUT_MS = 8_000;

export interface LidarSurvey {
  resolutionM: number | null;
  surveyYear: number | null;
  surveyName: string | null;
}

function pointsParam(points: Coordinates[]): string {
  return JSON.stringify({
    points: points.map((p) => [Number(p.lng.toFixed(7)), Number(p.lat.toFixed(7))]),
    spatialReference: { wkid: 4326 },
  });
}

export function buildSamplesUrl(points: Coordinates[]): string {
  const params = new URLSearchParams({
    geometry: pointsParam(points),
    geometryType: "esriGeometryMultipoint",
    returnFirstValueOnly: "true",
    interpolation: "RSP_BilinearInterpolation",
    f: "json",
  });
  return `${IMAGE_SERVER}/getSamples?${params.toString()}`;
}

export function buildIdentifyUrl(center: Coordinates): string {
  const params = new URLSearchParams({
    geometry: JSON.stringify({ x: center.lng, y: center.lat, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryPoint",
    returnGeometry: "false",
    returnCatalogItems: "true",
    f: "json",
  });
  return `${IMAGE_SERVER}/identify?${params.toString()}`;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Elevations in the order the points were sent; null where 3DEP has no value. */
export function parseSamples(json: unknown, count: number): (number | null)[] {
  const result: (number | null)[] = Array.from({ length: count }, () => null);
  const samples = (json as { samples?: unknown })?.samples;
  if (!Array.isArray(samples)) return result;
  samples.forEach((sample, index) => {
    const s = sample as { locationId?: unknown; value?: unknown };
    const id = toNumber(s.locationId) ?? index;
    const value = toNumber(s.value);
    // 3DEP marks missing data with very large negative numbers.
    if (id >= 0 && id < count && value !== null && value > -1000 && value < 9000) {
      result[id] = value;
    }
  });
  return result;
}

function yearFrom(value: unknown): number | null {
  const n = toNumber(value);
  if (n !== null) {
    if (n >= 1990 && n <= 2100) return Math.round(n);
    // Epoch milliseconds
    if (n > 6e11) {
      const year = new Date(n).getUTCFullYear();
      return year >= 1990 && year <= 2100 ? year : null;
    }
    return null;
  }
  if (typeof value === "string") {
    const match = value.match(/\b(19|20)\d{2}\b/);
    return match ? Number(match[0]) : null;
  }
  return null;
}

/** Resolution and survey year of the finest dataset under the spot. */
export function parseIdentify(json: unknown): LidarSurvey | null {
  const body = json as {
    catalogItems?: { features?: Array<{ attributes?: Record<string, unknown> }> };
    catalogItemVisibilities?: unknown[];
  };
  const features = body?.catalogItems?.features;
  if (!Array.isArray(features) || features.length === 0) return null;
  const visibility = Array.isArray(body.catalogItemVisibilities) ? body.catalogItemVisibilities : [];

  const candidates = features
    .map((feature, index) => {
      const a = feature.attributes ?? {};
      const resolution = toNumber(a.Resolution_X) ?? toNumber(a.LowPS);
      return {
        visible: visibility.length === 0 || toNumber(visibility[index]) !== 0,
        resolutionM: resolution !== null && resolution > 0 && resolution <= 100 ? resolution : null,
        surveyYear:
          yearFrom(a.AcquisitionDate) ?? yearFrom(a.EndDate) ?? yearFrom(a.StartDate) ?? yearFrom(a.ProductName),
        surveyName: typeof a.ProductName === "string" && a.ProductName.trim() ? a.ProductName.trim() : null,
      };
    })
    .filter((c) => c.resolutionM !== null);
  if (candidates.length === 0) return null;

  const pool = candidates.some((c) => c.visible) ? candidates.filter((c) => c.visible) : candidates;
  pool.sort((a, b) => (a.resolutionM ?? 99) - (b.resolutionM ?? 99));
  const best = pool[0];
  return { resolutionM: best.resolutionM, surveyYear: best.surveyYear, surveyName: best.surveyName };
}

/**
 * LiDAR terrain for a spot, or null where 3DEP has no LiDAR or the service
 * doesn't answer. Throws only on programming errors.
 */
async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetchWithTimeout(url, {}, REQUEST_TIMEOUT_MS);
    return response.ok ? await response.json() : null;
  } catch (error) {
    console.warn("[lidar] 3DEP request failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * LiDAR terrain for a spot, or null where 3DEP has no LiDAR or the service
 * doesn't answer.
 */
export async function fetchLidarTerrain(center: Coordinates): Promise<TerrainDerivatives | null> {
  if (!isInsideUs3depBounds(center.lat, center.lng)) return null;
  const grid = generateGrid3x3(center, LIDAR_SAMPLE_SPACING_M);
  const [samples, identify] = await Promise.all([
    getJson(buildSamplesUrl(grid)),
    getJson(buildIdentifyUrl(center)),
  ]);
  return lidarTerrainFrom(samples, identify, grid.length);
}

export function lidarTerrainFrom(
  samples: unknown,
  identify: unknown,
  count = 9,
): TerrainDerivatives | null {
  const survey = parseIdentify(identify);
  if (!survey || survey.resolutionM === null || survey.resolutionM > MAX_LIDAR_RESOLUTION_M) return null;
  const derived = deriveFromWindow(parseSamples(samples, count), LIDAR_SAMPLE_SPACING_M, {
    source: "usgs_3dep_lidar",
    resolutionM: survey.resolutionM,
  });
  if (!derived) return null;
  return { ...derived, surveyYear: survey.surveyYear, surveyName: survey.surveyName };
}

export function needsLidarTerrain(g: GeodataResult, center: Coordinates): boolean {
  return g.terrainDerivatives?.source !== "usgs_3dep_lidar" && isInsideUs3depBounds(center.lat, center.lng);
}

/** Put LiDAR slope in the brief, keeping 10 m numbers for anything LiDAR lacks. */
export function mergeLidarTerrain(g: GeodataResult, lidar: TerrainDerivatives): GeodataResult {
  const previous = g.terrainDerivatives;
  const terrainDerivatives: TerrainDerivatives = {
    ...lidar,
    aspectDegrees: lidar.aspectDegrees ?? previous?.aspectDegrees ?? null,
    terrainRuggednessIndex: lidar.terrainRuggednessIndex ?? previous?.terrainRuggednessIndex ?? null,
    relativeReliefM: lidar.relativeReliefM ?? previous?.relativeReliefM ?? null,
  };
  const existingMeta = g.sources.terrainDerivatives;
  const resolution = lidar.resolutionM ? `${formatResolution(lidar.resolutionM)} ` : "";
  const year = lidar.surveyYear ? `, flown ${lidar.surveyYear}` : "";
  return {
    ...g,
    terrainDerivatives,
    sources: {
      ...g.sources,
      ...(existingMeta
        ? {
            terrainDerivatives: {
              ...existingMeta,
              status: "live",
              provider: "USGS 3DEP",
              freshness: `${resolution}LiDAR${year}. Read from this device.`,
              lastUpdated: new Date().toISOString(),
            },
          }
        : {}),
    },
  };
}

export function formatResolution(resolutionM: number): string {
  if (resolutionM < 1) return `${Number(resolutionM.toFixed(1))} m`;
  return `${Math.round(resolutionM)} m`;
}
