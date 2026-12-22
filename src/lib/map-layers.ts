import type { StyleSpecification } from "maplibre-gl";
import type { GlobeViewMode } from "@/types";

/**
 * Basemaps and USGS 3DEP (LiDAR bare-earth) overlays for the 2D map.
 * Everything here is keyless, so the map works without new env vars.
 */

const THREE_DEP_IMAGE_SERVER =
  "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";

/** Rough bounds that cover the 50 states and territories where 3DEP exists. */
export const US_3DEP_BOUNDS: [number, number, number, number] = [-180, 17.5, -64, 72];

const USGS_ATTRIBUTION =
  '<a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noopener">USGS 3DEP</a>';

const THREE_DEP_INDEX_EXPORT =
  "https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer/export";
/** "1 meter" in the 3DEP Elevation Index: footprints of the 1 m bare-earth DEMs made from LiDAR. */
const ONE_METER_INDEX_LAYER = 1;

export type LidarOverlayId = "hillshade" | "slope" | "contours" | "coverage";

export interface LidarOverlay {
  id: LidarOverlayId;
  label: string;
  shortLabel: string;
  /** "render" draws the elevation with a 3DEP raster function; "coverage" shows where 1 m LiDAR exists. */
  kind: "render" | "coverage";
  rasterFunction: string;
  opacity: number;
  /** Lowest 2D zoom the overlay draws at. Defaults to 6 (about county level). */
  minZoom?: number;
  description: string;
}

export const LIDAR_OVERLAYS: LidarOverlay[] = [
  {
    id: "hillshade",
    label: "Bare-earth hillshade",
    shortLabel: "Hillshade",
    kind: "render",
    rasterFunction: "Hillshade Multidirectional",
    opacity: 0.6,
    description: "Ground surface with trees removed. Old roads, berms and cuts show up here.",
  },
  {
    id: "slope",
    label: "Slope",
    shortLabel: "Slope",
    kind: "render",
    rasterFunction: "Slope Map",
    opacity: 0.5,
    description: "Steepness from the bare-earth model. Warmer colors are steeper.",
  },
  {
    id: "contours",
    label: "Contours",
    shortLabel: "Contours",
    kind: "render",
    rasterFunction: "Contour 25",
    opacity: 0.85,
    description: "Contour lines drawn from the bare-earth model.",
  },
  {
    id: "coverage",
    label: "Where 1 m LiDAR exists",
    shortLabel: "Coverage",
    kind: "coverage",
    rasterFunction: "",
    opacity: 0.35,
    minZoom: 3,
    description: "Shaded areas have 1 m bare-earth elevation from LiDAR. Elsewhere the layers fall back to about 10 m.",
  },
];

export const LIDAR_SOURCE_NOTE =
  "USGS 3DEP bare-earth elevation. 1 m lidar where it has been flown, otherwise about 10 m. Survey years vary by area.";

export const NOT_FOR_NAVIGATION_NOTE = "Not for navigation.";

export function lidarTileUrl(rasterFunction: string): string {
  const rule = encodeURIComponent(JSON.stringify({ rasterFunction }));
  return (
    `${THREE_DEP_IMAGE_SERVER}?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857` +
    `&size=256,256&format=png&transparent=true&renderingRule=${rule}&f=image`
  );
}

/**
 * The same 3DEP rendering for Cesium's UrlTemplateImageryProvider, which fills
 * in each Web Mercator tile's bounds with its own template tags.
 */
export function lidarCesiumTileUrl(rasterFunction: string): string {
  const rule = encodeURIComponent(JSON.stringify({ rasterFunction }));
  return (
    `${THREE_DEP_IMAGE_SERVER}?bbox={westProjected},{southProjected},{eastProjected},{northProjected}` +
    `&bboxSR=3857&imageSR=3857&size={width},{height}&format=png&transparent=true` +
    `&renderingRule=${rule}&f=image`
  );
}

/** 1 m LiDAR footprints from the 3DEP Elevation Index, as 2D map tiles. */
export function lidarCoverageTileUrl(): string {
  return (
    `${THREE_DEP_INDEX_EXPORT}?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857` +
    `&size=256,256&format=png32&transparent=true&layers=show:${ONE_METER_INDEX_LAYER}&f=image`
  );
}

/** The same footprints for Cesium's UrlTemplateImageryProvider. */
export function lidarCoverageCesiumTileUrl(): string {
  return (
    `${THREE_DEP_INDEX_EXPORT}?bbox={westProjected},{southProjected},{eastProjected},{northProjected}` +
    `&bboxSR=3857&imageSR=3857&size={width},{height}&format=png32&transparent=true` +
    `&layers=show:${ONE_METER_INDEX_LAYER}&f=image`
  );
}

/** 2D tile URL for any overlay. */
export function overlayTileUrl(overlay: LidarOverlay): string {
  return overlay.kind === "coverage" ? lidarCoverageTileUrl() : lidarTileUrl(overlay.rasterFunction);
}

/** 3D (Cesium) tile URL for any overlay. */
export function overlayCesiumTileUrl(overlay: LidarOverlay): string {
  return overlay.kind === "coverage"
    ? lidarCoverageCesiumTileUrl()
    : lidarCesiumTileUrl(overlay.rasterFunction);
}

export function lidarSourceId(id: LidarOverlayId): string {
  return `lidar-${id}`;
}

const ESRI_ATTRIBUTION = "Esri, Maxar, Earthstar Geographics, and the GIS user community";

function rasterStyle(
  sources: Record<string, { tiles: string[]; attribution: string; maxzoom?: number; bounds?: [number, number, number, number] }>,
): StyleSpecification {
  return {
    version: 8,
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: Object.fromEntries(
      Object.entries(sources).map(([id, source]) => [
        id,
        {
          type: "raster" as const,
          tiles: source.tiles,
          tileSize: 256,
          attribution: source.attribution,
          maxzoom: source.maxzoom ?? 19,
          ...(source.bounds ? { bounds: source.bounds } : {}),
        },
      ]),
    ),
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0b1220" } },
      ...Object.keys(sources).map((id) => ({
        id: `${id}-layer`,
        type: "raster" as const,
        source: id,
      })),
    ],
  };
}

/**
 * Road: OpenFreeMap (OpenStreetMap vector tiles, global, keyless).
 * Satellite: Esri World Imagery (same imagery family the 3D globe uses).
 * Terrain: Esri World Hillshade everywhere, USGS Topo on top inside the US.
 */
export function basemapStyle(mode: GlobeViewMode): StyleSpecification | string {
  switch (mode) {
    case "satellite":
      return rasterStyle({
        imagery: {
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          ],
          attribution: ESRI_ATTRIBUTION,
          maxzoom: 19,
        },
      });
    case "water-terrain":
      return rasterStyle({
        relief: {
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
          ],
          attribution: "Esri World Hillshade",
          maxzoom: 16,
        },
        usgsTopo: {
          tiles: [
            "https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}",
          ],
          attribution: '<a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>',
          maxzoom: 16,
          bounds: US_3DEP_BOUNDS,
        },
      });
    case "road":
    default:
      return "https://tiles.openfreemap.org/styles/liberty";
  }
}

export function isInsideUs3depBounds(lat: number, lng: number): boolean {
  const [west, south, east, north] = US_3DEP_BOUNDS;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

export { USGS_ATTRIBUTION };
