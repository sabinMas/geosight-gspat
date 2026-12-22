import type { RasterDEMSourceSpecification } from "maplibre-gl";

/**
 * 3D terrain for the 2D map: AWS Terrain Tiles (Terrarium encoding), which are
 * public, keyless and global, so tilting works in South America too, not only
 * where 3DEP has LiDAR.
 */
export const MAP_TERRAIN_SOURCE_ID = "terrain-dem";
export const MAP_TERRAIN_EXAGGERATION = 1.3;
/** How far the map tilts when 3D terrain is turned on. MapLibre allows up to 85. */
export const MAP_TERRAIN_PITCH = 60;

export const MAP_TERRAIN_SOURCE: RasterDEMSourceSpecification = {
  type: "raster-dem",
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  tileSize: 256,
  maxzoom: 15,
  encoding: "terrarium",
  attribution:
    '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">AWS Terrain Tiles</a>',
};
