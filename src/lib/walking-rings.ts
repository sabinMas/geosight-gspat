import type { Coordinates } from "@/types";

/** Minutes of walking each ring stands for. */
export const WALKING_RING_MINUTES = [15, 30, 60] as const;
export const WALKING_RINGS_SOURCE_ID = "walking-rings";

/** Tobler's hiking function: km/h for a gradient (rise over run, signed). */
export function toblerKmh(gradient: number): number {
  return 6 * Math.exp(-3.5 * Math.abs(gradient + 0.05));
}

/**
 * Walking pace for ground with this slope, averaging the climb and the descent,
 * since the rings point every way at once. Unknown slope counts as flat.
 */
export function walkingPaceKmh(slopeDegrees: number | null | undefined): number {
  const deg = typeof slopeDegrees === "number" && Number.isFinite(slopeDegrees) ? Math.min(Math.abs(slopeDegrees), 60) : 0;
  const gradient = Math.tan((deg * Math.PI) / 180);
  return (toblerKmh(gradient) + toblerKmh(-gradient)) / 2;
}

/** A circle as a closed polygon ring, good enough at walking distances. */
export function circleRing(center: Coordinates, radiusKm: number, steps = 64): Array<[number, number]> {
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * Math.max(Math.cos((center.lat * Math.PI) / 180), 0.01);
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([
      center.lng + (radiusKm * Math.sin(angle)) / kmPerDegLng,
      center.lat + (radiusKm * Math.cos(angle)) / kmPerDegLat,
    ]);
  }
  return ring;
}

export interface WalkingRing {
  minutes: number;
  radiusKm: number;
}

export function walkingRings(slopeDegrees: number | null | undefined): WalkingRing[] {
  const pace = walkingPaceKmh(slopeDegrees);
  return WALKING_RING_MINUTES.map((minutes) => ({ minutes, radiusKm: (pace * minutes) / 60 }));
}

export function buildWalkingRings(
  center: Coordinates,
  slopeDegrees: number | null | undefined,
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  return {
    type: "FeatureCollection",
    features: walkingRings(slopeDegrees).map((ring) => ({
      type: "Feature",
      properties: { minutes: ring.minutes },
      geometry: { type: "LineString", coordinates: circleRing(center, ring.radiusKm) },
    })),
  };
}

function miles(km: number): string {
  const mi = km * 0.621371;
  return mi < 10 ? mi.toFixed(1) : String(Math.round(mi));
}

/** "15 min ≈ 0.8 mi" for each ring. */
export function walkingRingLabels(slopeDegrees: number | null | undefined): string[] {
  return walkingRings(slopeDegrees).map((ring) => `${ring.minutes} min ≈ ${miles(ring.radiusKm)} mi`);
}

export function describeWalkingPace(slopeDegrees: number | null | undefined): string {
  const mph = walkingPaceKmh(slopeDegrees) * 0.621371;
  const known = typeof slopeDegrees === "number" && Number.isFinite(slopeDegrees);
  const ground = known ? `the ${Math.round(Math.abs(slopeDegrees))}° slope at your spot` : "flat ground";
  return `Straight-line reach at about ${mph.toFixed(1)} mph, a trail pace for ${ground}. Brush, creeks and big climbs take longer.`;
}
