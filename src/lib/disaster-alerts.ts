import type { GdacsAlertSummary, GdacsAlertSummaryItem } from "@/types";
import { alertHeadline, type AlertCheck } from "@/lib/weather-watch";

/** GDACS lists disasters for the whole world. Only ones this close are treated as being about the spot. */
export const NEARBY_DISASTER_KM = 500;

const LEVELS = ["green", "orange", "red"];

export function alertLevelRank(alert: GdacsAlertSummaryItem): number {
  return LEVELS.indexOf(alert.alertLevel.trim().toLowerCase()) + 1;
}

/**
 * Active disasters within NEARBY_DISASTER_KM, worst first. Older saved briefs
 * have no nearby list, so there it comes from the few alerts that were kept.
 */
export function nearbyDisasters(summary: GdacsAlertSummary | null | undefined): GdacsAlertSummaryItem[] {
  if (!summary) return [];
  const pool =
    summary.nearbyAlerts ??
    [summary.nearestAlert, ...(summary.featuredAlerts ?? [])].filter(
      (alert, index, all): alert is GdacsAlertSummaryItem =>
        Boolean(alert) &&
        all.findIndex((other) => other?.eventId === alert?.eventId && other?.episodeId === alert?.episodeId) === index,
    );
  return pool
    .filter((alert) => alert.distanceKm !== null && alert.distanceKm <= NEARBY_DISASTER_KM)
    .sort((a, b) => alertLevelRank(b) - alertLevelRank(a) || (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
}

/** The card's badge: about this spot only, and never an all-clear when a check is missing. */
export function alertBadge(
  local: AlertCheck,
  summary: GdacsAlertSummary | null,
): { text: string; tone: "red" | "orange" | "neutral" } {
  if (local.state === "active") {
    const serious = local.alerts.some((alert) => alert.severity === "Extreme" || alert.severity === "Severe");
    return { text: alertHeadline(local.alerts), tone: serious ? "red" : "orange" };
  }
  const nearby = nearbyDisasters(summary);
  if (nearby.length > 0) {
    const rank = alertLevelRank(nearby[0]);
    return {
      text: `${nearby.length} disaster alert${nearby.length > 1 ? "s" : ""} within ${NEARBY_DISASTER_KM} km`,
      tone: rank === 3 ? "red" : rank === 2 ? "orange" : "neutral",
    };
  }
  if (local.state === "unchecked") return { text: "Couldn't check weather alerts", tone: "neutral" };
  if (!summary) return { text: "Couldn't check the disaster feed", tone: "neutral" };
  return { text: `No disaster alerts within ${NEARBY_DISASTER_KM} km`, tone: "neutral" };
}
