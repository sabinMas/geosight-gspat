import { fetchWithTimeout } from "@/lib/network";
import type { Coordinates, GeodataResult, NwsAlertSummary } from "@/types";

/** What /api/weather-alerts answers. */
export interface FreshAlerts {
  checkedAt: string;
  summary: NwsAlertSummary;
}

const REQUEST_TIMEOUT_MS = 12_000;

export async function fetchFreshAlerts({ lat, lng }: Coordinates): Promise<FreshAlerts> {
  const response = await fetchWithTimeout(`/api/weather-alerts?lat=${lat}&lng=${lng}`, {}, REQUEST_TIMEOUT_MS);
  if (!response.ok) throw new Error(`Weather alerts failed (${response.status}).`);
  const body = (await response.json()) as Partial<FreshAlerts>;
  if (!body.checkedAt || !Array.isArray(body.summary?.alerts)) throw new Error("Weather alerts came back unreadable.");
  return body as FreshAlerts;
}

/** Only US briefs have weather alerts to refresh. */
export function needsFreshAlerts(geodata: GeodataResult | null | undefined): boolean {
  const status = geodata?.sources?.weatherAlerts?.status;
  return status !== undefined && status !== "unavailable";
}

export function mergeFreshAlerts(geodata: GeodataResult, fresh: FreshAlerts): GeodataResult {
  // The CDN copy can be older than what the brief came with.
  const current = Date.parse(geodata.sources.weatherAlerts?.lastUpdated ?? "");
  if (geodata.weatherAlerts && current > Date.parse(fresh.checkedAt)) return geodata;
  return {
    ...geodata,
    weatherAlerts: fresh.summary,
    sources: {
      ...geodata.sources,
      weatherAlerts: {
        ...geodata.sources.weatherAlerts,
        status: "live",
        lastUpdated: fresh.checkedAt,
        freshness: "Checked again every 5 minutes while GeoSight is open",
      },
    },
  };
}

/**
 * The newest check failed. Warnings already on screen stay, and "limited"
 * tells every screen that an earlier "none" no longer counts.
 */
export function markAlertsUnchecked(geodata: GeodataResult): GeodataResult {
  if (geodata.sources.weatherAlerts?.status === "limited") return geodata;
  return {
    ...geodata,
    sources: {
      ...geodata.sources,
      weatherAlerts: { ...geodata.sources.weatherAlerts, status: "limited" },
    },
  };
}
