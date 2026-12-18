import { SPOT_GRID_SIZE, SPOT_GRID_SPACING_M } from "@/lib/spot-grid";

/**
 * What you can see from a spot on bare ground: rays every 5 degrees out to the
 * edge of the spot grid, marking each step visible when nothing nearer rises
 * above the line of sight. Trees and buildings aren't in bare-earth data, so
 * the real view is usually smaller.
 */

/** Eye height above the ground. */
export const EYE_HEIGHT_M = 1.7;
const RAY_COUNT = 72;
export const SECTOR_NAMES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type SectorName = (typeof SECTOR_NAMES)[number];

export interface SectorView {
  sector: SectorName;
  /** Farthest visible ground in this direction, in meters. */
  farthestM: number;
  /** True when the view reaches the edge of the checked area. */
  reachesEdge: boolean;
}

export interface Viewshed {
  /** Share of the ground within the radius you can see, 0 to 1 (by area). */
  visibleShare: number;
  radiusM: number;
  sectors: SectorView[];
}

function sample(values: (number | null)[], size: number, x: number, y: number): number | null {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 + 1 >= size || y0 + 1 >= size) return null;
  const fx = x - x0;
  const fy = y - y0;
  const corners = [
    values[y0 * size + x0],
    values[y0 * size + x0 + 1],
    values[(y0 + 1) * size + x0],
    values[(y0 + 1) * size + x0 + 1],
  ];
  if (corners.some((z) => z === null || !Number.isFinite(z))) return null;
  const [a, b, c, d] = corners as number[];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/** The view from the center of a square grid (rows north to south), or null without data there. */
export function computeViewshed(
  values: (number | null)[],
  size: number = SPOT_GRID_SIZE,
  spacingM: number = SPOT_GRID_SPACING_M,
  eyeHeightM: number = EYE_HEIGHT_M,
): Viewshed | null {
  if (values.length !== size * size) return null;
  const center = (size - 1) / 2;
  const ground = values[center * size + center];
  if (ground === null || !Number.isFinite(ground)) return null;
  const eye = ground + eyeHeightM;
  const steps = Math.floor(center);
  const radiusM = steps * spacingM;

  let seenArea = 0;
  let totalArea = 0;
  const farthest = new Array(SECTOR_NAMES.length).fill(0);

  for (let ray = 0; ray < RAY_COUNT; ray++) {
    const bearing = (ray * 2 * Math.PI) / RAY_COUNT;
    const dx = Math.sin(bearing);
    const dy = -Math.cos(bearing);
    let maxSlope = -Infinity;
    let rayFarthest = 0;
    for (let step = 1; step <= steps; step++) {
      const z = sample(values, size, center + dx * step, center + dy * step);
      // Farther rings stand for more ground, so weight by distance.
      totalArea += step;
      if (z === null) continue;
      const distance = step * spacingM;
      const slope = (z - eye) / distance;
      if (slope >= maxSlope - 1e-9) {
        seenArea += step;
        rayFarthest = distance;
      }
      maxSlope = Math.max(maxSlope, slope);
    }
    const sector = Math.round((ray * 360) / RAY_COUNT / 45) % SECTOR_NAMES.length;
    farthest[sector] = Math.max(farthest[sector], rayFarthest);
  }

  return {
    visibleShare: totalArea > 0 ? seenArea / totalArea : 0,
    radiusM,
    sectors: SECTOR_NAMES.map((sector, index) => ({
      sector,
      farthestM: farthest[index],
      reachesEdge: farthest[index] >= radiusM - spacingM,
    })),
  };
}
