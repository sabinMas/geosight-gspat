import type { Coordinates } from "@/types";
import { fetchElevationGrid } from "@/lib/lidar-terrain";

/**
 * One bare-earth elevation grid around a spot, shared by the saddle finder and
 * the view check so a spot is only fetched once: 81 x 81 cells, 20 m apart,
 * about a mile across.
 */
export const SPOT_GRID_SIZE = 81;
export const SPOT_GRID_SPACING_M = 20;

type Grid = (number | null)[];

const grids = new Map<string, Promise<Grid | null>>();

export function spotGridKey(coords: Coordinates): string {
  return `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`;
}

/** The grid for a spot, fetched once per session. A failed fetch is retried next time. */
export function getSpotGrid(coords: Coordinates): Promise<Grid | null> {
  const key = spotGridKey(coords);
  const existing = grids.get(key);
  if (existing) return existing;
  const request = fetchElevationGrid(coords, SPOT_GRID_SIZE, SPOT_GRID_SPACING_M)
    .then((values) => {
      if (!values) grids.delete(key);
      return values;
    })
    .catch(() => {
      grids.delete(key);
      return null;
    });
  grids.set(key, request);
  return request;
}
