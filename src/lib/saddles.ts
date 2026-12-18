/**
 * Saddles: low passes in a ridge, where the ground rises on two opposite sides
 * and falls on the other two. Animals and people often cross ridges there.
 *
 * Works on a small bare-earth elevation grid around the spot (USGS 3DEP). For
 * each cell it walks a ring of 16 points around it: the ground has to switch
 * between higher and lower at least four times, and the cell has to sit below
 * two opposite points and above two others, by real amounts. These are terrain shapes, not sightings.
 */

/** 81 x 81 cells, 20 m apart: about a mile across. */
export const SADDLE_GRID_SIZE = 81;
export const SADDLE_GRID_SPACING_M = 20;
/**
 * Two ring sizes, so both small notches and wider passes show up.
 * radius is in cells; deadband is the height change that still counts as level
 * (to ignore noise); minRelief is how much both the rising and the falling sides
 * must change over the radius.
 */
const SCALES = [
  { radius: 3, deadband: 1.5, minRelief: 5 },
  { radius: 8, deadband: 3, minRelief: 12 },
] as const;
/** Keep saddles at least this far apart. */
const MIN_SEPARATION_M = 150;
export const MAX_SADDLES = 3;

export interface Saddle {
  /** Straight-line distance from the spot. */
  distanceM: number;
  /** Compass bearing from the spot, degrees clockwise from north. */
  bearingDeg: number;
  elevationM: number;
  /** How much the ground rises on both ridge sides, within 60 m or 160 m of the saddle. */
  riseM: number;
  /** Offsets from the spot, for drawing on a map later. */
  eastM: number;
  northM: number;
}

function ringOffsets(radius: number) {
  return Array.from({ length: 16 }, (_, k) => {
    const angle = (k * Math.PI) / 8;
    return { dRow: -Math.round(radius * Math.cos(angle)), dCol: Math.round(radius * Math.sin(angle)) };
  });
}

interface Run {
  sign: 1 | -1;
  extreme: number;
}

/** Runs of rising and falling ground around the ring, joined across the wrap. */
function ringRuns(diffs: number[], deadband: number): Run[] {
  const runs: Run[] = [];
  for (const d of diffs) {
    const sign = d >= deadband ? 1 : d <= -deadband ? -1 : 0;
    if (sign === 0) continue;
    const last = runs[runs.length - 1];
    if (last && last.sign === sign) {
      last.extreme = sign === 1 ? Math.max(last.extreme, d) : Math.min(last.extreme, d);
    } else {
      runs.push({ sign, extreme: d });
    }
  }
  if (runs.length > 1 && runs[0].sign === runs[runs.length - 1].sign) {
    const tail = runs.pop() as Run;
    runs[0].extreme = tail.sign === 1 ? Math.max(runs[0].extreme, tail.extreme) : Math.min(runs[0].extreme, tail.extreme);
  }
  return runs;
}

/**
 * Saddles in a square grid (rows north to south), nearest first.
 * Returns at most MAX_SADDLES.
 */
export function findSaddles(
  values: (number | null)[],
  size: number = SADDLE_GRID_SIZE,
  spacingM: number = SADDLE_GRID_SPACING_M,
): Saddle[] {
  if (values.length !== size * size) return [];
  const at = (row: number, col: number) => values[row * size + col];
  const center = (size - 1) / 2;
  const candidates: Array<Saddle & { strength: number }> = [];

  for (const { radius, deadband, minRelief } of SCALES) {
    const ring = ringOffsets(radius);
    for (let row = radius; row < size - radius; row++) {
      for (let col = radius; col < size - radius; col++) {
        const z0 = at(row, col);
        if (z0 === null || !Number.isFinite(z0)) continue;
        const diffs: number[] = [];
        let complete = true;
        for (const { dRow, dCol } of ring) {
          const z = at(row + dRow, col + dCol);
          if (z === null || !Number.isFinite(z)) {
            complete = false;
            break;
          }
          diffs.push(z - z0);
        }
        if (!complete) continue;
        if (ringRuns(diffs, deadband).length < 4) continue;
        // A true saddle sits below two opposite points and above two others.
        // This also rules out cells just off a sharp ridge crest.
        let rise = -Infinity;
        let fall = -Infinity;
        for (let k = 0; k < 8; k++) {
          rise = Math.max(rise, Math.min(diffs[k], diffs[k + 8]));
          fall = Math.max(fall, Math.min(-diffs[k], -diffs[k + 8]));
        }
        const relief = Math.min(rise, fall);
        if (relief < minRelief) continue;
        const eastM = (col - center) * spacingM;
        const northM = (center - row) * spacingM;
        candidates.push({
          distanceM: Math.hypot(eastM, northM),
          bearingDeg: ((Math.atan2(eastM, northM) * 180) / Math.PI + 360) % 360,
          elevationM: z0,
          riseM: rise,
          eastM,
          northM,
          // Relative to the scale's threshold, so both ring sizes compare fairly.
          strength: relief / minRelief,
        });
      }
    }
  }

  // Strongest first, then drop any within MIN_SEPARATION_M of a stronger one.
  candidates.sort((a, b) => b.strength - a.strength);
  const kept: typeof candidates = [];
  for (const c of candidates) {
    if (kept.every((k) => Math.hypot(k.eastM - c.eastM, k.northM - c.northM) >= MIN_SEPARATION_M)) {
      kept.push(c);
    }
  }
  return kept
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, MAX_SADDLES)
    .map(({ strength: _strength, ...saddle }) => saddle);
}
