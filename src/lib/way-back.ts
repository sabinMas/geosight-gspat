import type { Coordinates } from "@/types";
import { circleRing } from "@/lib/walking-rings";

/**
 * Where the phone says the user is standing, and how far back to the spot
 * they picked. Used for the live position dot and the "way back" line.
 */
export interface UserFix extends Coordinates {
  /** GPS accuracy radius in meters, when the phone reports one. */
  accuracyM: number | null;
  /** Direction of travel in degrees from north, when moving. */
  headingDeg: number | null;
  /** When the fix was taken, in ms since epoch. */
  at: number;
}

export const USER_ACCURACY_SOURCE_ID = "user-accuracy";

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
/** Closer than this, the user counts as standing at the spot. */
const AT_SPOT_M = 30;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance in km. */
export function distanceKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from `from` to `to`, in degrees clockwise from north (0 to 360). */
export function bearingDeg(from: Coordinates, to: Coordinates): number {
  const phi1 = toRad(from.lat);
  const phi2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function compassPoint(degrees: number): string {
  return COMPASS_POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

/** Miles for longer distances, feet when close, in the brief's own style. */
export function describeDistance(km: number): string {
  const mi = km * 0.621371;
  if (mi < 0.1) return `${Math.max(10, Math.round((km * 3280.84) / 10) * 10)} ft`;
  return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}

/** How sure the phone is of the fix, in plain words. */
export function describeAccuracy(accuracyM: number | null | undefined): string | null {
  if (typeof accuracyM !== "number" || !Number.isFinite(accuracyM) || accuracyM <= 0) return null;
  if (accuracyM > 160) return `GPS rough, within ${describeDistance(accuracyM / 1000)}`;
  return `GPS within ${Math.max(10, Math.round((accuracyM * 3.28084) / 10) * 10)} ft`;
}

/**
 * One line telling the user where the spot is from where they stand, or that
 * they're at it. A fix less precise than the gap counts as "at the spot".
 */
export function describeWayToSpot(fix: UserFix, spot: Coordinates): string {
  const km = distanceKm(fix, spot);
  const meters = km * 1000;
  const slack = Math.max(AT_SPOT_M, fix.accuracyM ?? 0);
  if (meters <= slack) return "You're at the spot";
  return `Spot is ${describeDistance(km)} ${compassPoint(bearingDeg(fix, spot))} of you`;
}

/** A brief this close to the pin counts as the pin's own. */
const SAME_BRIEF_M = 50;

/**
 * Where the brief on screen was made, when that isn't the pin: a saved brief
 * can come from up to a mile away. Null when it's the pin's own brief.
 */
export function describeBriefOffset(briefSpot: Coordinates, pin: Coordinates): string | null {
  const km = distanceKm(pin, briefSpot);
  if (km * 1000 <= SAME_BRIEF_M) return null;
  return `This brief is for a spot ${describeDistance(km)} ${compassPoint(bearingDeg(pin, briefSpot))} of your pin.`;
}

/** The accuracy circle around the user, for the map. */
export function accuracyCircle(fix: UserFix): GeoJSON.FeatureCollection {
  if (typeof fix.accuracyM !== "number" || fix.accuracyM <= 0) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [circleRing(fix, fix.accuracyM / 1000, 48)] },
      },
    ],
  };
}

/** Turn a browser position into a fix the app can pass around. */
export function fixFromPosition(position: GeolocationPosition): UserFix {
  const { latitude, longitude, accuracy, heading } = position.coords;
  return {
    lat: latitude,
    lng: longitude,
    accuracyM: typeof accuracy === "number" && Number.isFinite(accuracy) ? accuracy : null,
    headingDeg: typeof heading === "number" && Number.isFinite(heading) ? heading : null,
    at: position.timestamp || Date.now(),
  };
}

/** The parts of a DeviceOrientationEvent the compass needs. */
export interface OrientationReading {
  alpha?: number | null;
  absolute?: boolean;
  webkitCompassHeading?: number;
}

/**
 * Which way the top of the phone points, in degrees from north, from a
 * device orientation reading. Null when the reading isn't tied to north.
 * `screenAngleDeg` corrects for a phone held sideways.
 */
export function headingFromOrientation(reading: OrientationReading, screenAngleDeg = 0): number | null {
  let heading: number | null = null;
  if (typeof reading.webkitCompassHeading === "number" && Number.isFinite(reading.webkitCompassHeading)) {
    heading = reading.webkitCompassHeading;
  } else if (reading.absolute && typeof reading.alpha === "number" && Number.isFinite(reading.alpha)) {
    // alpha grows counterclockwise from north.
    heading = 360 - reading.alpha;
  }
  if (heading === null) return null;
  return (((heading + screenAngleDeg) % 360) + 360) % 360;
}

/** How far to turn an arrow drawn pointing up so it points at the spot. */
export function arrowRotation(bearingToSpotDeg: number, headingDeg: number): number {
  return (((bearingToSpotDeg - headingDeg) % 360) + 360) % 360;
}
