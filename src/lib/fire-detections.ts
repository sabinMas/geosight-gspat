import type { GeodataResult } from "@/types";
import { compassPoint, describeDistance } from "@/lib/way-back";

/**
 * How "fires nearby" is counted and worded, shared by the server lookup and
 * every screen that shows it.
 */

/** A heat spot this close counts as nearby. About 30 miles. */
export const ACTIVE_FIRE_RADIUS_KM = 50;

/** How far out the lookup goes to say how far the nearest heat spot is. About 90 miles. */
export const FIRE_SEARCH_KM = 150;

export const ACTIVE_FIRE_DAYS = 5;

/** VIIRS reports hot ground, and can't tell a wildfire from a gas flare. */
export const HEAT_SPOT_NOTE = "Can also be gas flares, industry or farm burning.";

type FireReading = Pick<
  GeodataResult["hazards"],
  "activeFireCount7d" | "nearestFireKm" | "nearestFireBearingDeg" | "activeFireRadiusKm"
>;

export type HeatSpotUnits = "mi" | "km";
type Units = HeatSpotUnits;

const RADIUS_LABEL: Record<Units, string> = { mi: "about 30 mi", km: `${ACTIVE_FIRE_RADIUS_KM} km` };
const SEARCH_LABEL: Record<Units, string> = { mi: "about 90 mi", km: `${FIRE_SEARCH_KM} km` };

/**
 * Heat spots within ACTIVE_FIRE_RADIUS_KM, or null when the check failed.
 * Briefs saved before the radius was recorded counted a box about 1,100 km
 * wide, so all they can still say is whether the nearest one is inside it.
 */
export function countNearbyHeatSpots(hazards: FireReading): { count: number | null; atLeast: boolean } {
  const count = hazards.activeFireCount7d ?? null;
  if (count === null || count === 0 || hazards.activeFireRadiusKm === ACTIVE_FIRE_RADIUS_KM) {
    return { count, atLeast: false };
  }
  const nearestKm = hazards.nearestFireKm ?? null;
  return nearestKm !== null && nearestKm <= ACTIVE_FIRE_RADIUS_KM
    ? { count: 1, atLeast: true }
    : { count: 0, atLeast: false };
}

/** "12 mi NW" or "19.3 km NW". Null when none was found inside the search area. */
export function describeNearestHeatSpot(hazards: FireReading, units: Units): string | null {
  const km = hazards.nearestFireKm ?? null;
  if (km === null) return null;
  // The last half mile of the 50 km circle rounds to 31 mi, past the "about 30 mi" it's counted in.
  const miles = km <= ACTIVE_FIRE_RADIUS_KM && km * 0.621371 >= 30.5 ? RADIUS_LABEL.mi : describeDistance(km);
  const distance = units === "mi" ? miles : `${km.toFixed(1)} km`;
  const bearing = hazards.nearestFireBearingDeg;
  return typeof bearing === "number" ? `${distance} ${compassPoint(bearing)}` : distance;
}

export interface HeatSpotSummary {
  count: number;
  /** The big number on a card: "12", "1 or more" or "None seen". */
  value: string;
  /** Radius, period and nearest, to sit under the number. */
  detail: string;
  /** All of it in one sentence. */
  sentence: string;
}

/** Null means the check failed, which is not the same as none. */
export function describeHeatSpots(hazards: FireReading, units: Units): HeatSpotSummary | null {
  const { count, atLeast } = countNearbyHeatSpots(hazards);
  if (count === null) return null;
  const nearest = describeNearestHeatSpot(hazards, units);
  const nearestText = nearest ? `Nearest ${nearest}.` : `None within ${SEARCH_LABEL[units]} either.`;
  const within = `within ${RADIUS_LABEL[units]}`;
  const value = count === 0 ? "None seen" : atLeast ? "1 or more" : String(count);
  return {
    count,
    value,
    detail: `Satellite heat spots ${within}, last ${ACTIVE_FIRE_DAYS} days. ${nearestText}`,
    sentence:
      count === 0
        ? `Satellites saw no heat spots ${within} in the last ${ACTIVE_FIRE_DAYS} days. ${nearestText}`
        : `Satellites saw ${value} heat spot${value === "1" ? "" : "s"} ${within} in the last ${ACTIVE_FIRE_DAYS} days. ${nearestText} ${HEAT_SPOT_NOTE}`,
  };
}
