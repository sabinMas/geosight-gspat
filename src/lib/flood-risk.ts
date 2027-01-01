import type { FemaFloodCheck, FloodZoneResult, GeodataResult } from "@/types";

/**
 * What GeoSight can say about flooding at a spot. A river discharge forecast
 * is never a stand-in for FEMA's flood zone.
 */

export type FloodLevel = "high" | "moderate" | "low" | "undetermined";

/** Only for a FEMA zone. Null for a river discharge forecast. */
export function floodLevel(flood: FloodZoneResult | null | undefined): FloodLevel | null {
  if (!flood?.floodZone || flood.source !== "fema") return null;
  if (flood.isSpecialFloodHazard) return "high";
  if (flood.floodZone === "D") return "undetermined";
  // Older maps use B for shaded X and C for unshaded X.
  if (flood.floodZone === "C") return "low";
  if (flood.floodZone === "X") {
    // Shaded X (0.2% yearly chance, shallow or small-stream 1%) and land that only a levee keeps dry.
    return /pct|levee|future/i.test(flood.label) ? "moderate" : "low";
  }
  return "moderate";
}

/**
 * How the FEMA lookup went. Older saved briefs don't say, so their gaps count as
 * failures, not as "no map", unless the brief itself says the spot is outside the
 * US, which is what an "unavailable" US weather alert source means.
 */
export function femaFloodCheck(geodata: Pick<GeodataResult, "floodZone" | "femaFloodCheck" | "sources">): FemaFloodCheck {
  if (geodata.floodZone?.source === "fema") return "mapped";
  if (geodata.femaFloodCheck) return geodata.femaFloodCheck;
  if (geodata.sources?.weatherAlerts?.status === "unavailable") return "outside";
  return geodata.floodZone && geodata.sources?.floodZone?.status === "live" ? "outside" : "failed";
}

export const FEMA_GAP_TEXT = {
  unmapped: "FEMA has no flood map here",
  failed: "Couldn't get FEMA's flood zone",
} as const;

/** One line for tables, trends, reports and chat. */
export function describeFlood(geodata: GeodataResult | null | undefined): string {
  if (!geodata) return "Flood zone not loaded";
  const check = femaFloodCheck(geodata);
  if (check === "mapped") return geodata.floodZone?.label ?? FEMA_GAP_TEXT.failed;
  const flood = geodata.floodZone;
  const river =
    flood?.source === "glofas"
      ? `River discharge forecast: ${(flood.dischargeRiskLabel ?? "unknown").toLowerCase()}, which is not a flood zone`
      : null;
  const gap = check === "outside" ? "FEMA flood maps only cover the US" : FEMA_GAP_TEXT[check];
  return river ? `${gap}. ${river}` : gap;
}
