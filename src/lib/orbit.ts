/**
 * Numbers for the "Fly around" orbit on the 3D globe: the camera circles the
 * selected spot, looking down at it, one full turn per lap.
 */

/** One lap takes this long. Slow enough to read the ground as it turns. */
export const ORBIT_LAP_SECONDS = 72;
/** Looking down at the spot at this angle (degrees below the horizon). */
export const ORBIT_PITCH_DEGREES = -32;
export const ORBIT_MIN_RANGE_M = 900;
export const ORBIT_MAX_RANGE_M = 12_000;
export const ORBIT_DEFAULT_RANGE_M = 3_000;

/** Heading after `elapsedMs`, in degrees 0 to 360, starting from `startDegrees`. */
export function orbitHeadingDegrees(startDegrees: number, elapsedMs: number): number {
  const turned = (elapsedMs / 1000 / ORBIT_LAP_SECONDS) * 360;
  const heading = (startDegrees + turned) % 360;
  return heading < 0 ? heading + 360 : heading;
}

/**
 * How far out to circle: keep the camera's current distance when it's in a
 * sensible range, so the orbit starts where the person was looking.
 */
export function orbitRangeMeters(currentDistanceM: number | null | undefined): number {
  if (currentDistanceM === null || currentDistanceM === undefined || !Number.isFinite(currentDistanceM)) {
    return ORBIT_DEFAULT_RANGE_M;
  }
  return Math.min(ORBIT_MAX_RANGE_M, Math.max(ORBIT_MIN_RANGE_M, currentDistanceM));
}
