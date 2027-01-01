import { describeWayToSpot, type UserFix } from "@/lib/way-back";
import type { Coordinates } from "@/types";

/**
 * What the phone's locate button does with its first GPS fix.
 * - "brief": nothing is picked yet, so where the person stands becomes the spot.
 * - "follow": a spot is open and they're standing at it, so just follow.
 * - "offer": a spot is open somewhere else. Follow, and offer a brief here;
 *   never swap out the spot they scouted on our own.
 */
export type LocateAction = "brief" | "follow" | "offer";

export function locateAction(fix: UserFix, openSpot: Coordinates | null): LocateAction {
  if (!openSpot) return "brief";
  return describeWayToSpot(fix, openSpot) === "You're at the spot" ? "follow" : "offer";
}

/** The small message that goes with "offer". */
export function describeFollowing(options: { canBriefHere: boolean; onGlobe: boolean }): string {
  const where = options.onGlobe ? "Following you. The 2D map shows where you are." : "Following you on the map.";
  return options.canBriefHere
    ? `${where} Your spot's brief stays open.`
    : `${where} There's no signal for a brief where you stand, so your spot's brief stays open.`;
}
