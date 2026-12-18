import { PADUS_QUERY_URL, PADUS_SOURCE_LABEL } from "@/lib/land-status";
import { US_3DEP_BOUNDS } from "@/lib/map-layers";

/**
 * PAD-US public land boundaries for the 2D map. The browser asks the USGS
 * PAD-US feature service for the shapes in view as GeoJSON, so no new key,
 * tile host or env var is needed.
 */

export type Bbox = [west: number, south: number, east: number, north: number];

/** Below this zoom the shapes get too many and too coarse to be useful. */
export const PUBLIC_LAND_MIN_ZOOM = 9;

/** Cap per request. The service flags when more shapes were left out. */
export const PUBLIC_LAND_MAX_FEATURES = 1000;

export const PUBLIC_LAND_SOURCE_ID = "public-land";

export const PUBLIC_LAND_NOTE =
  `${PADUS_SOURCE_LABEL}. Mapped as public isn't the same as open to every use. ` +
  "Boundaries can be off by tens of meters, so check signs on the ground.";

export interface PublicLandLegendItem {
  label: string;
  color: string;
}

const FEDERAL = "#4ade80";
const STATE_LOCAL = "#60a5fa";
const TRIBAL = "#f59e0b";
const NOT_PUBLIC = "#a8a29e";

export const PUBLIC_LAND_LEGEND: PublicLandLegendItem[] = [
  { label: "Federal", color: FEDERAL },
  { label: "State or local", color: STATE_LOCAL },
  { label: "Tribal", color: TRIBAL },
  { label: "Private or nonprofit (not public)", color: NOT_PUBLIC },
];

/** MapLibre color expression keyed on the PAD-US manager type code. */
export const PUBLIC_LAND_COLOR = [
  "match",
  ["get", "Mang_Type"],
  "FED",
  FEDERAL,
  ["STAT", "DIST", "LOC", "TERR", "JNT"],
  STATE_LOCAL,
  "TRIB",
  TRIBAL,
  NOT_PUBLIC,
] as const;

/** Closed areas (Pub_Access XA) are drawn fainter than open ones. */
export const PUBLIC_LAND_FILL_OPACITY = [
  "case",
  ["==", ["get", "Pub_Access"], "XA"],
  0.08,
  0.22,
] as const;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Grow the view by a margin and snap it to a grid, so small pans reuse the
 * last result and repeated views hit the browser cache.
 */
export function paddedFetchBbox(view: Bbox, margin = 0.25): Bbox {
  const [west, south, east, north] = view;
  const padX = (east - west) * margin;
  const padY = (north - south) * margin;
  const step = Math.max((east - west) / 4, 0.01);
  const snapDown = (value: number) => Math.floor(value / step) * step;
  const snapUp = (value: number) => Math.ceil(value / step) * step;
  return [
    clamp(snapDown(west - padX), -180, 180),
    clamp(snapDown(south - padY), -90, 90),
    clamp(snapUp(east + padX), -180, 180),
    clamp(snapUp(north + padY), -90, 90),
  ].map((value) => Number(value.toFixed(5))) as Bbox;
}

export function bboxContains(outer: Bbox, inner: Bbox): boolean {
  return (
    inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3]
  );
}

export function bboxTouchesUs(view: Bbox): boolean {
  const [west, south, east, north] = US_3DEP_BOUNDS;
  return view[0] <= east && view[2] >= west && view[1] <= north && view[3] >= south;
}

/**
 * View-box query for PAD-US shapes. `degreesPerPixel` sets how much the
 * service may simplify each outline, which keeps responses small.
 */
export function buildPublicLandUrl(bbox: Bbox, degreesPerPixel: number): string {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox.join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "Unit_Nm,Mang_Type,Pub_Access",
    returnGeometry: "true",
    outSR: "4326",
    maxAllowableOffset: String(Number(degreesPerPixel.toPrecision(2))),
    geometryPrecision: "5",
    resultRecordCount: String(PUBLIC_LAND_MAX_FEATURES),
    f: "geojson",
  });
  return `${PADUS_QUERY_URL}?${params.toString()}`;
}

export interface PublicLandResult {
  data: GeoJSON.FeatureCollection;
  /** True when the service left some shapes out of this view. */
  truncated: boolean;
}

export async function fetchPublicLand(
  bbox: Bbox,
  degreesPerPixel: number,
  signal?: AbortSignal,
): Promise<PublicLandResult> {
  const response = await fetch(buildPublicLandUrl(bbox, degreesPerPixel), { signal });
  if (!response.ok) throw new Error(`PAD-US returned ${response.status}`);
  const json = (await response.json()) as Partial<GeoJSON.FeatureCollection> & {
    error?: unknown;
    exceededTransferLimit?: boolean;
    properties?: { exceededTransferLimit?: boolean };
  };
  if (json.error || !Array.isArray(json.features)) throw new Error("PAD-US returned no shapes");
  const features = json.features;
  return {
    data: { type: "FeatureCollection", features },
    truncated:
      Boolean(json.exceededTransferLimit || json.properties?.exceededTransferLimit) ||
      features.length >= PUBLIC_LAND_MAX_FEATURES,
  };
}
