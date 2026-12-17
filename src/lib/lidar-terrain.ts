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

/** Which dataset 3DEP used under the center sample, and its pixel size. */
export function parseSampleSource(json: unknown, centerIndex = 4): { rasterId: number | null; resolutionM: number | null } {
  const samples = (json as { samples?: unknown })?.samples;
  if (!Array.isArray(samples)) return { rasterId: null, resolutionM: null };
  const center =
    samples.find((sample) => toNumber((sample as { locationId?: unknown }).locationId) === centerIndex) ??
    samples[centerIndex];
  const c = (center ?? {}) as { rasterId?: unknown; resolution?: unknown };
  const resolution = toNumber(c.resolution);
  return {
    rasterId: toNumber(c.rasterId),
    resolutionM: resolution !== null && resolution > 0 && resolution <= 100 ? resolution : null,
  };
}

function yearIn(value: unknown): number | null {
  const n = toNumber(value);
  if (n !== null) {
    if (n >= 1990 && n <= 2100) return Math.round(n);
    // 3DEP writes dates as yyyymmdd, as a number or a string.
    if (n >= 19_900_101 && n <= 21_001_231) return Math.floor(n / 10_000);
    // Epoch milliseconds
    if (n > 6e11 && n < 5e12) return new Date(n).getUTCFullYear();
    return null;
  }
  if (typeof value === "string") {
    const match = value.match(/(?:^|[^0-9])((?:19|20)\d{2})(?:[^0-9]|$)/);
    return match ? Number(match[1]) : null;
  }
  return null;
}

/**
 * Pixel size and survey year of the dataset under the spot. The 3DEP catalog
 * mixes real datasets (Category 1) with overview pyramids (Category 2), and
 * puts the pixel size in LowPS; Resolution_X is often empty or in degrees.
 */
export function parseIdentify(json: unknown, rasterId: number | null = null): LidarSurvey | null {
  const body = json as {
    catalogItems?: { features?: Array<{ attributes?: Record<string, unknown> }> };
    properties?: { Values?: unknown[] };
  };
  const features = body?.catalogItems?.features;
  if (!Array.isArray(features) || features.length === 0) return null;
  const values = Array.isArray(body.properties?.Values) ? body.properties.Values : [];

  const candidates = features
    .map((feature, index) => {
      const a = feature.attributes ?? {};
      const lowPs = toNumber(a.LowPS);
      const name = [a.Name, a.title].find((v): v is string => typeof v === "string" && v.trim() !== "") ?? null;
      return {
        objectId: toNumber(a.OBJECTID),
        isDataset: toNumber(a.Category) === 1 || (a.Category === undefined && lowPs !== null),
        hasValue: values.length === 0 || toNumber(values[index]) !== null,
        resolutionM: lowPs !== null && lowPs > 0 && lowPs <= 100 ? lowPs : null,
        surveyYear:
          yearIn(a.Name) ?? yearIn(a.EndDate) ?? yearIn(a.StartDate) ?? yearIn(a.AcquisitionDate),
        surveyName: name ? name.trim() : null,
      };
    })
    .filter((c) => c.isDataset && c.hasValue && c.resolutionM !== null);

  const match = rasterId !== null ? candidates.find((c) => c.objectId === rasterId) : undefined;
  const best = match ?? [...candidates].sort((a, b) => (a.resolutionM ?? 99) - (b.resolutionM ?? 99))[0];
  if (!best) return null;
  return { resolutionM: best.resolutionM, surveyYear: best.surveyYear, surveyName: best.surveyName };
}

export const lidarDebug: string[] = [];
async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetchWithTimeout(url, {}, REQUEST_TIMEOUT_MS);
    const body = response.ok ? await response.json() : null;
    lidarDebug.push(`${response.status}:${JSON.stringify(body).slice(0, 80)}`);
    return body;
  } catch (error) {
    lidarDebug.push(`ERR:${error instanceof Error ? error.name + " " + error.message : String(error)}`);
    console.warn("[lidar] 3DEP request failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * LiDAR terrain for a spot, or null where 3DEP has no LiDAR or the service
 * doesn't answer.
 */
async function probe(label: string, url: string, init: RequestInit = {}) {
  const t0 = Date.now();
  try {
    const r = await fetchWithTimeout(url, init, 15_000);
    lidarDebug.push(`${label}:${r.type}/${r.status}/${Date.now() - t0}ms/acao=${r.headers.get("access-control-allow-origin")}`);
  } catch (e) {
    lidarDebug.push(`${label}:ERR ${e instanceof Error ? e.message : String(e)} ${Date.now() - t0}ms`);
  }
}

export async function fetchLidarTerrain(center: Coordinates): Promise<TerrainDerivatives | null> {
  if (!isInsideUs3depBounds(center.lat, center.lng)) return null;
  const tile =
    "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-13555000,6010000,-13554000,6011000&bboxSR=3857&imageSR=3857&size=256,256&format=png&transparent=true&renderingRule=%7B%22rasterFunction%22%3A%22Hillshade%20Multidirectional%22%7D&f=image";
  await Promise.all([
    probe("idCors", buildIdentifyUrl(center)),
    probe("idNoCors", buildIdentifyUrl(center), { mode: "no-cors" }),
    probe("tileCors", tile),
    probe("info", `${IMAGE_SERVER}?f=json`),
  ]);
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
  const source = parseSampleSource(samples, Math.floor(count / 2));
  const survey = parseIdentify(identify, source.rasterId);
  const resolutionM = source.resolutionM ?? survey?.resolutionM ?? null;
  if (resolutionM === null || resolutionM > MAX_LIDAR_RESOLUTION_M) return null;
  const derived = deriveFromWindow(parseSamples(samples, count), LIDAR_SAMPLE_SPACING_M, {
    source: "usgs_3dep_lidar",
    resolutionM,
  });
  if (!derived) return null;
  return { ...derived, surveyYear: survey?.surveyYear ?? null, surveyName: survey?.surveyName ?? null };
}

export function needsLidarTerrain(g: GeodataResult, center: Coordinates): boolean {
  return g.terrainDerivatives?.source !== "usgs_3dep_lidar" && isInsideUs3depBounds(center.lat, center.lng);
}

/** Put LiDAR slope in the brief, keeping 10 m numbers for anything LiDAR lacks. */
export function mergeLidarTerrain(g: GeodataResult, lidar: TerrainDerivatives): GeodataResult {
  const previous = g.terrainDerivatives;
  const terrainDerivatives: TerrainDerivatives = {
    ...lidar,
    // Flat LiDAR ground (often hydro-flattened water) has no facing direction,
    // so only borrow the 10 m aspect when LiDAR had no slope at all.
    aspectDegrees:
      lidar.slopeDegrees === null
        ? (previous?.aspectDegrees ?? null)
        : lidar.slopeDegrees < 1
          ? null
          : (lidar.aspectDegrees ?? previous?.aspectDegrees ?? null),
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
