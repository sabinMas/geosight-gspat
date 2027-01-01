import type { Coordinates, GeodataResult, TerrainDerivatives } from "@/types";
import { fetchWithTimeout } from "@/lib/network";
import { deriveFromWindow } from "@/lib/terrain-derivatives";
import { isInOrNearUs } from "@/lib/us-territory";

/**
 * 1 m LiDAR slope for a spot, read from this device.
 *
 * The USGS 3DEP image service doesn't answer our servers, so the brief starts
 * with 10 m slope and this swaps in LiDAR numbers where 3DEP has them. It asks
 * for a 3x3 elevation image (the same kind of request the map tiles make, which
 * the service allows from browsers) with cells 3 m apart on the ground, and runs
 * the same Horn-method window as the 10 m path, so slope is in true meters.
 * A light catalog query says which survey is under the spot and when it was flown.
 */

const IMAGE_SERVER = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer";
const EARTH_RADIUS_M = 6_378_137;

/** 3 m between samples smooths 1 m noise while staying well under 10 m. */
export const LIDAR_SAMPLE_SPACING_M = 3;
/** Anything coarser than this isn't LiDAR, so the 10 m numbers stay. */
export const MAX_LIDAR_RESOLUTION_M = 3;
/** The service often takes 5 to 15 seconds to answer. */
const REQUEST_TIMEOUT_MS = 20_000;

export interface LidarSurvey {
  resolutionM: number | null;
  surveyYear: number | null;
  surveyName: string | null;
}

/**
 * A size x size elevation image centered on the spot. Web Mercator is
 * conformal, so cells that are spacing / cos(latitude) wide in projected units
 * are `spacingM` apart on the ground.
 */
export function buildElevationGridUrl(center: Coordinates, size: number, spacingM: number): string {
  const latRad = (center.lat * Math.PI) / 180;
  const x = EARTH_RADIUS_M * ((center.lng * Math.PI) / 180);
  const y = EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  const cell = spacingM / Math.max(Math.cos(latRad), 0.01);
  const half = (cell * size) / 2;
  const bbox = [x - half, y - half, x + half, y + half].map((v) => v.toFixed(2)).join(",");
  const params = new URLSearchParams({
    bbox,
    bboxSR: "3857",
    imageSR: "3857",
    size: `${size},${size}`,
    format: "tiff",
    pixelType: "F32",
    compression: "None",
    noData: "-9999",
    interpolation: "RSP_BilinearInterpolation",
    renderingRule: JSON.stringify({ rasterFunction: "None" }),
    f: "image",
  });
  return `${IMAGE_SERVER}/exportImage?${params.toString()}`;
}

/** A 3x3 image centered on the spot, cells 3 m apart on the ground. */
export function buildElevationImageUrl(center: Coordinates): string {
  return buildElevationGridUrl(center, 3, LIDAR_SAMPLE_SPACING_M);
}

export function buildCatalogQueryUrl(center: Coordinates): string {
  const params = new URLSearchParams({
    where: "Category = 1",
    geometry: JSON.stringify({ x: center.lng, y: center.lat, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryPoint",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "OBJECTID,Name,Category,LowPS,StartDate,EndDate,AcquisitionDate",
    returnGeometry: "false",
    f: "json",
  });
  return `${IMAGE_SERVER}/query?${params.toString()}`;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Reads an uncompressed, single-band Float32 TIFF (strips or tiles) into
 * row-major values, north row first. Returns null for anything else.
 * 3DEP marks missing data with -9999 or very large negative numbers.
 */
export function parseFloat32Tiff(
  buffer: ArrayBuffer,
): { width: number; height: number; values: (number | null)[] } | null {
  if (buffer.byteLength < 8) return null;
  const view = new DataView(buffer);
  const order = view.getUint16(0, false);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  if (view.getUint16(2, le) !== 42) return null;
  const ifd = view.getUint32(4, le);
  if (ifd + 2 > buffer.byteLength) return null;

  const typeSize: Record<number, number> = { 1: 1, 3: 2, 4: 4, 16: 8 };
  const tags = new Map<number, number[]>();
  const entries = view.getUint16(ifd, le);
  for (let i = 0; i < entries; i++) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > buffer.byteLength) return null;
    const tag = view.getUint16(at, le);
    const type = view.getUint16(at + 2, le);
    const count = view.getUint32(at + 4, le);
    const size = typeSize[type];
    if (!size || count > 1_000_000) continue;
    const base = count * size <= 4 ? at + 8 : view.getUint32(at + 8, le);
    if (base + count * size > buffer.byteLength) return null;
    const read: number[] = [];
    for (let j = 0; j < count; j++) {
      const p = base + j * size;
      read.push(
        type === 1 ? view.getUint8(p)
          : type === 3 ? view.getUint16(p, le)
            : type === 4 ? view.getUint32(p, le)
              : Number(view.getBigUint64(p, le)),
      );
    }
    tags.set(tag, read);
  }

  const one = (tag: number, fallback?: number) => tags.get(tag)?.[0] ?? fallback;
  const width = one(256);
  const height = one(257);
  if (!width || !height || width * height > 10_000) return null;
  if (one(259, 1) !== 1 || one(258) !== 32 || one(339, 1) !== 3 || one(277, 1) !== 1) return null;

  const cell = (pos: number): number | null => {
    if (pos + 4 > buffer.byteLength) return null;
    const v = view.getFloat32(pos, le);
    return Number.isFinite(v) && v > -1000 && v < 9000 ? v : null;
  };
  const values: (number | null)[] = [];
  const tileOffsets = tags.get(324);
  if (tileOffsets) {
    const tw = one(322);
    const th = one(323);
    if (!tw || !th) return null;
    const across = Math.ceil(width / tw);
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const tile = Math.floor(row / th) * across + Math.floor(col / tw);
        const offset = tileOffsets[tile];
        if (offset === undefined) return null;
        values.push(cell(offset + ((row % th) * tw + (col % tw)) * 4));
      }
    }
    return { width, height, values };
  }
  const stripOffsets = tags.get(273);
  if (!stripOffsets) return null;
  const rowsPerStrip = one(278, height) ?? height;
  for (let row = 0; row < height; row++) {
    const offset = stripOffsets[Math.floor(row / rowsPerStrip)];
    if (offset === undefined) return null;
    for (let col = 0; col < width; col++) {
      values.push(cell(offset + ((row % rowsPerStrip) * width + col) * 4));
    }
  }
  return { width, height, values };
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
export function parseCatalog(json: unknown, rasterId: number | null = null): LidarSurvey | null {
  const body = json as {
    catalogItems?: { features?: Array<{ attributes?: Record<string, unknown> }> };
    features?: Array<{ attributes?: Record<string, unknown> }>;
    properties?: { Values?: unknown[] };
  };
  const features = body?.catalogItems?.features ?? body?.features;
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

async function get<T>(url: string, read: (response: Response) => Promise<T>): Promise<T | null> {
  try {
    const response = await fetchWithTimeout(url, {}, REQUEST_TIMEOUT_MS);
    return response.ok ? await read(response) : null;
  } catch (error) {
    console.warn("[lidar] 3DEP request failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** A square elevation grid around the spot, rows north to south, or null when 3DEP doesn't answer. */
export async function fetchElevationGrid(
  center: Coordinates,
  size: number,
  spacingM: number,
): Promise<(number | null)[] | null> {
  if (!isInOrNearUs(center.lat, center.lng)) return null;
  const image = await get(buildElevationGridUrl(center, size, spacingM), (r) => r.arrayBuffer());
  const grid = image ? parseFloat32Tiff(image) : null;
  return grid && grid.width === size && grid.height === size ? grid.values : null;
}

/** What the LiDAR check found. "failed" means USGS didn't answer, which says nothing about the spot. */
export type LidarResult =
  | { status: "lidar"; terrain: TerrainDerivatives }
  | { status: "none" }
  | { status: "failed" };

/** LiDAR terrain for a spot, keeping "USGS has none here" apart from "USGS didn't answer". */
export async function fetchLidarTerrain(center: Coordinates): Promise<LidarResult> {
  if (!isInOrNearUs(center.lat, center.lng)) return { status: "none" };
  const [image, catalog] = await Promise.all([
    get(buildElevationImageUrl(center), (r) => r.arrayBuffer()),
    get(buildCatalogQueryUrl(center), (r) => r.json() as Promise<unknown>),
  ]);
  // ArcGIS reports its own errors in the body of a 200, without a features list.
  if (!Array.isArray((catalog as { features?: unknown } | null)?.features)) return { status: "failed" };
  if (!hasLidar(parseCatalog(catalog))) return { status: "none" };
  const grid = image ? parseFloat32Tiff(image) : null;
  // The catalog lists LiDAR here, so a missing image is a failed read, not a "no".
  if (grid?.width !== 3 || grid.height !== 3) return { status: "failed" };
  const terrain = lidarTerrainFrom(grid.values, catalog);
  return terrain ? { status: "lidar", terrain } : { status: "none" };
}

function hasLidar(survey: LidarSurvey | null): survey is LidarSurvey & { resolutionM: number } {
  return survey !== null && survey.resolutionM !== null && survey.resolutionM <= MAX_LIDAR_RESOLUTION_M;
}

export function lidarTerrainFrom(
  window3x3: (number | null)[] | null,
  catalog: unknown,
): TerrainDerivatives | null {
  if (!window3x3) return null;
  const survey = parseCatalog(catalog);
  if (!hasLidar(survey)) return null;
  const derived = deriveFromWindow(window3x3, LIDAR_SAMPLE_SPACING_M, {
    source: "usgs_3dep_lidar",
    resolutionM: survey.resolutionM,
  });
  if (!derived) return null;
  return { ...derived, surveyYear: survey.surveyYear, surveyName: survey.surveyName };
}

export function needsLidarTerrain(g: GeodataResult, center: Coordinates): boolean {
  return g.terrainDerivatives?.source !== "usgs_3dep_lidar" && isInOrNearUs(center.lat, center.lng);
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

/**
 * Where the LiDAR check for the selected spot stands: LiDAR found, still
 * checking, checked and none found, USGS didn't answer, or not known
 * (offline, outside the US, or a saved brief).
 */
export type LidarCheck = "lidar" | "checking" | "none" | "failed" | "unknown";

/** One line naming the survey year and resolution under the selected spot. */
export function describeSpotSurvey(
  terrain: TerrainDerivatives | null | undefined,
  check: LidarCheck,
): string | null {
  if (check === "lidar" && terrain?.source === "usgs_3dep_lidar") {
    const resolution = terrain.resolutionM ? `${formatResolution(terrain.resolutionM)} ` : "";
    return terrain.surveyYear
      ? `${resolution}LiDAR, flown ${terrain.surveyYear}`
      : `${resolution}LiDAR, survey year not listed`;
  }
  if (check === "checking") return "Checking for 1 m LiDAR here";
  if (check === "failed") return "Couldn't reach USGS to check for LiDAR";
  if (check === "none") {
    return terrain?.resolutionM
      ? `About ${formatResolution(terrain.resolutionM)} elevation, no 1 m LiDAR found here`
      : "No 1 m LiDAR found here";
  }
  return null;
}
