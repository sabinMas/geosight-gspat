import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { NwsAlertItem, NwsAlertSummary } from "@/types";

// NWS only covers the US — caller is responsible for checking isUS before calling.
const NWS_ALERTS_URL = "https://api.weather.gov/alerts/active";

const SEVERITY_ORDER: Record<string, number> = {
  Extreme: 4,
  Severe: 3,
  Moderate: 2,
  Minor: 1,
  Unknown: 0,
};

type NwsFeature = {
  id?: string;
  properties?: {
    event?: string | null;
    severity?: string | null;
    urgency?: string | null;
    areaDesc?: string | null;
    headline?: string | null;
    effective?: string | null;
    onset?: string | null;
    expires?: string | null;
    ends?: string | null;
    "@id"?: string | null;
  };
};

type NwsFeatureCollection = {
  type?: string;
  features?: NwsFeature[];
};

export async function fetchNwsAlerts(lat: number, lng: number): Promise<NwsAlertSummary> {
  const url = `${NWS_ALERTS_URL}?point=${lat.toFixed(4)},${lng.toFixed(4)}`;

  const response = await fetchWithTimeout(url, {
    headers: {
      Accept: "application/geo+json",
      "User-Agent": "GeoSight/1.0 (geosight-gspat.vercel.app)",
    },
    cache: "no-store", // alerts change fast; each route sets its own short cache
  }, EXTERNAL_TIMEOUTS.standard);

  if (response.status === 404) {
    // NWS returns 404 for points outside its forecast zones: there are no alerts to show.
    return { totalAlerts: 0, extremeOrSevere: 0, alerts: [] };
  }
  if (!response.ok) {
    // Anything else (429, 500, 503) means we don't know. Never report that as
    // "no alerts in effect": someone could head out into a winter storm warning.
    throw new Error(`NWS alerts request failed (${response.status}).`);
  }

  const data = (await response.json()) as NwsFeatureCollection;
  if (!Array.isArray(data.features)) {
    // Not an alert list. That is "don't know", never "none".
    throw new Error("NWS alerts answer had no alert list.");
  }
  const features = data.features;

  const alerts: NwsAlertItem[] = features
    .map((f): NwsAlertItem | null => {
      const p = f.properties;
      if (!p?.event) return null;
      return {
        id: f.id ?? String(Math.random()),
        event: p.event,
        severity: p.severity ?? "Unknown",
        urgency: p.urgency ?? "Unknown",
        areaDesc: p.areaDesc ?? "",
        headline: p.headline ?? null,
        effective: p.effective ?? null,
        onset: p.onset ?? null,
        expires: p.expires ?? null,
        ends: p.ends ?? null,
        url: p["@id"] ?? null,
      };
    })
    .filter((a): a is NwsAlertItem => a !== null)
    .sort(
      (a, b) =>
        (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0),
    )
    .slice(0, 10); // cap at 10 for display

  const extremeOrSevere = alerts.filter(
    (a) => a.severity === "Extreme" || a.severity === "Severe",
  ).length;

  return { totalAlerts: alerts.length, extremeOrSevere, alerts };
}
