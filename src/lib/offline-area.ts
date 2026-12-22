import type { Coordinates } from "@/types";

/**
 * Plan and run a download of the map tiles around a spot, so the 2D map still
 * draws there with no signal. Tiles go into the cache the service worker reads
 * first (public/sw.js), under the exact URLs MapLibre will ask for.
 */

/** Must match AREAS_CACHE in public/sw.js, which looks here before the network. */
export const OFFLINE_AREAS_CACHE = "geosight-areas-v1";
/** How far around the spot to save, in km. */
export const OFFLINE_AREA_RADIUS_KM = 3;
/** Most detailed zoom to save; about 1.6 m per pixel at mid latitudes. */
export const OFFLINE_MAX_ZOOM = 16;
/** Least detailed zoom to save, so the map still draws when zoomed out a bit. */
export const OFFLINE_MIN_ZOOM = 10;
/** Upper limit on tiles in one download, to protect the phone's data and storage. */
export const OFFLINE_MAX_TILES = 1500;

export type Bbox = [number, number, number, number];

export interface TileTemplate {
  template: string;
  /** Every URL template of the source; MapLibre spreads tiles across them by (x + y). */
  templates?: string[];
  minzoom: number;
  maxzoom: number;
  bounds?: Bbox;
  scheme?: "xyz" | "tms";
}

export interface TileCoord {
  x: number;
  y: number;
  z: number;
}

const EARTH_RADIUS_M = 6378137;
const MAX_LAT = 85.0511287798066;

export function areaBbox(center: Coordinates, radiusKm: number): Bbox {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01));
  return [center.lng - dLng, center.lat - dLat, center.lng + dLng, center.lat + dLat];
}

export function lngLatToTile(lng: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
}

export function tilesInBbox(bbox: Bbox, z: number): TileCoord[] {
  const [west, south, east, north] = bbox;
  const topLeft = lngLatToTile(west, north, z);
  const bottomRight = lngLatToTile(east, south, z);
  const tiles: TileCoord[] = [];
  for (let x = topLeft.x; x <= bottomRight.x; x += 1) {
    for (let y = topLeft.y; y <= bottomRight.y; y += 1) tiles.push({ x, y, z });
  }
  return tiles;
}

function bboxesOverlap(a: Bbox, b: Bbox): boolean {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

/** Same as @mapbox/whoots-js getTileBBox, which MapLibre uses for {bbox-epsg-3857}. */
export function tileBbox3857(x: number, y: number, z: number): string {
  const flippedY = 2 ** z - y - 1;
  const merc = (px: number, py: number) => {
    const resolution = (2 * Math.PI * EARTH_RADIUS_M) / 256 / 2 ** z;
    return [
      px * resolution - (2 * Math.PI * EARTH_RADIUS_M) / 2.0,
      py * resolution - (2 * Math.PI * EARTH_RADIUS_M) / 2.0,
    ];
  };
  const min = merc(x * 256, flippedY * 256);
  const max = merc((x + 1) * 256, (flippedY + 1) * 256);
  return `${min[0]},${min[1]},${max[0]},${max[1]}`;
}

function quadkey(z: number, x: number, y: number): string {
  let key = "";
  for (let i = z; i > 0; i -= 1) {
    const mask = 1 << (i - 1);
    key += (x & mask ? 1 : 0) + (y & mask ? 2 : 0);
  }
  return key;
}

/** Fill a tile URL template the way MapLibre does (CanonicalTileID.url). */
export function tileUrl(template: string, tile: TileCoord, scheme: "xyz" | "tms" = "xyz", pixelRatio = 1): string {
  const { x, y, z } = tile;
  return template
    .replace(/{prefix}/g, (x % 16).toString(16) + (y % 16).toString(16))
    .replace(/{z}/g, String(z))
    .replace(/{x}/g, String(x))
    .replace(/{y}/g, String(scheme === "tms" ? 2 ** z - y - 1 : y))
    .replace(/{ratio}/g, pixelRatio > 1 ? "@2x" : "")
    .replace(/{quadkey}/g, quadkey(z, x, y))
    .replace(/{bbox-epsg-3857}/g, tileBbox3857(x, y, z));
}

/**
 * Every tile URL needed to draw the area at each saved zoom, across all the
 * map's tile sources. Drops the most detailed zoom levels if the total would
 * go over the limit, and reports the zoom it stopped at.
 */
export function planAreaTiles(
  sources: TileTemplate[],
  center: Coordinates,
  options: { radiusKm?: number; minZoom?: number; maxZoom?: number; maxTiles?: number; pixelRatio?: number } = {},
): { urls: string[]; maxZoom: number } {
  const radiusKm = options.radiusKm ?? OFFLINE_AREA_RADIUS_KM;
  const minZoom = options.minZoom ?? OFFLINE_MIN_ZOOM;
  const maxTiles = options.maxTiles ?? OFFLINE_MAX_TILES;
  const bbox = areaBbox(center, radiusKm);

  for (let maxZoom = options.maxZoom ?? OFFLINE_MAX_ZOOM; maxZoom >= minZoom; maxZoom -= 1) {
    const urls = new Set<string>();
    for (const source of sources) {
      if (source.bounds && !bboxesOverlap(source.bounds, bbox)) continue;
      const low = Math.max(minZoom, source.minzoom);
      const high = Math.min(maxZoom, source.maxzoom);
      for (let z = low; z <= high; z += 1) {
        for (const tile of tilesInBbox(bbox, z)) {
          const templates = source.templates?.length ? source.templates : [source.template];
          const template = templates[(tile.x + tile.y) % templates.length];
          urls.add(tileUrl(template, tile, source.scheme, options.pixelRatio));
        }
      }
    }
    if (urls.size <= maxTiles || maxZoom === minZoom) {
      return { urls: Array.from(urls).slice(0, maxTiles), maxZoom };
    }
  }
  return { urls: [], maxZoom: minZoom };
}

export interface DownloadProgress {
  done: number;
  failed: number;
  total: number;
}

/**
 * Fetch each tile and keep it in the tile cache. Tiles already saved are
 * skipped. A few run at once so a weak connection isn't swamped.
 */
export async function downloadTiles(
  urls: string[],
  onProgress: (progress: DownloadProgress) => void,
  signal?: AbortSignal,
  concurrency = 4,
): Promise<DownloadProgress> {
  const progress: DownloadProgress = { done: 0, failed: 0, total: urls.length };
  if (typeof caches === "undefined") {
    progress.failed = urls.length;
    onProgress({ ...progress });
    return progress;
  }
  const cache = await caches.open(OFFLINE_AREAS_CACHE);
  let next = 0;

  const worker = async () => {
    while (next < urls.length && !signal?.aborted) {
      const url = urls[next];
      next += 1;
      try {
        const existing = await cache.match(url, { ignoreVary: true });
        if (!existing) {
          const response = await fetch(url, { mode: "cors", signal });
          if (!response.ok) throw new Error(String(response.status));
          await cache.put(url, response);
        }
        progress.done += 1;
      } catch {
        if (signal?.aborted) break;
        progress.failed += 1;
      }
      onProgress({ ...progress });
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
  return progress;
}

/** Rough size of a download, for the confirm step. Map tiles average about 20 KB. */
export function describeDownloadSize(tileCount: number): string {
  const mb = (tileCount * 20) / 1024;
  return mb < 1 ? "under 1 MB" : `about ${Math.round(mb)} MB`;
}

/** How much of the map is saved on purpose, in tiles. */
export async function countSavedAreaTiles(): Promise<number> {
  if (typeof caches === "undefined") return 0;
  try {
    const cache = await caches.open(OFFLINE_AREAS_CACHE);
    return (await cache.keys()).length;
  } catch {
    return 0;
  }
}

export async function clearSavedAreas(): Promise<void> {
  if (typeof caches === "undefined") return;
  await caches.delete(OFFLINE_AREAS_CACHE);
}
