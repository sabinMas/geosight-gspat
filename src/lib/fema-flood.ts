import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { FemaFloodCheck, FloodZoneResult } from "@/types";
import { isInUsTerritory } from "@/lib/us-territory";

const FEMA_FLOOD_ENDPOINTS = [
  "https://hazards.fema.gov/gis/nfhl/rest/services/public/NFHL/MapServer/28/query",
  "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query",
] as const;

// Layer 16 = Base Flood Elevation (BFE) lines, only meaningful for SFHA zones. Layer 17 is profile baselines.
const FEMA_BFE_ENDPOINTS = [
  "https://hazards.fema.gov/gis/nfhl/rest/services/public/NFHL/MapServer/16/query",
  "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/16/query",
] as const;

type FemaAttributes = {
  FLD_ZONE?: string | null;
  ZONE_SUBTY?: string | null;
  SFHA_TF?: string | null;
};

type FemaFeature = {
  attributes?: FemaAttributes;
};

type FemaResponse = {
  features?: FemaFeature[];
  /** ArcGIS reports a rejected query here, inside an HTTP 200. */
  error?: { code?: number; message?: string };
};

function describeFloodZone(
  floodZone: string,
  subtype: string | null,
  isSpecialFloodHazard: boolean,
) {
  if (floodZone === "X") {
    return subtype
      ? `Zone X - ${subtype.toLowerCase()}`
      : "Zone X - outside FEMA's high-risk areas";
  }

  if (isSpecialFloodHazard) {
    return subtype
      ? `Zone ${floodZone} Special Flood Hazard Area - ${subtype.toLowerCase()}`
      : `Zone ${floodZone} Special Flood Hazard Area`;
  }

  return subtype ? `Zone ${floodZone} - ${subtype.toLowerCase()}` : `Zone ${floodZone}`;
}

/**
 * Asks one FEMA server. An empty list means FEMA has nothing mapped here.
 * Anything that isn't a list of features throws, because that is "don't know".
 */
async function queryArcGis<T>(url: string): Promise<T[]> {
  const response = await fetchWithTimeout(
    url,
    {
      headers: { Accept: "application/json" },
      // Errors come back as HTTP 200, and the fetch cache would keep one for a day.
      // The brief's own cache already limits how often this runs.
      cache: "no-store",
    },
    EXTERNAL_TIMEOUTS.standard,
  );
  if (!response.ok) throw new Error(`FEMA answered HTTP ${response.status}.`);
  const payload = (await response.json()) as { features?: T[]; error?: FemaResponse["error"] };
  if (payload.error || !Array.isArray(payload.features)) {
    throw new Error(`FEMA rejected the query: ${payload.error?.message ?? "no feature list"}.`);
  }
  return payload.features;
}

type BfeAttributes = {
  ELEV?: number | string | null;
  LEN_UNIT?: string | null;
};

type BfeFeature = {
  attributes?: BfeAttributes;
  geometry?: { paths?: number[][][] };
};

/** Meters from the point to the closest part of a line, on a flat map. Fine over a few hundred meters. */
function distanceToLineM(lat: number, lng: number, paths: number[][][]) {
  const perLng = 111_320 * Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  for (const path of paths) {
    const points = path.map(([x, y]) => [(x - lng) * perLng, (y - lat) * 111_320]);
    points.forEach(([x1, y1], index) => {
      const [x2, y2] = points[index + 1] ?? [x1, y1];
      const [dx, dy] = [x2 - x1, y2 - y1];
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, -(x1 * dx + y1 * dy) / lengthSquared));
      best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy));
    });
  }
  return best;
}

/** The elevation on the nearest BFE line, in feet. Null when no line has a usable one. */
export function nearestBaseFloodElevationFt(features: BfeFeature[], lat: number, lng: number): number | null {
  let best: { distanceM: number; feet: number } | null = null;
  for (const { attributes, geometry } of features) {
    const raw = attributes?.ELEV;
    const elevation = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    const paths = geometry?.paths;
    // FEMA writes -9999 for "not known".
    if (!Number.isFinite(elevation) || elevation <= 0 || !paths?.length) continue;
    const feet = /^m/i.test(attributes?.LEN_UNIT?.trim() ?? "") ? elevation * 3.28084 : elevation;
    const distanceM = distanceToLineM(lat, lng, paths);
    if (!best || distanceM < best.distanceM) best = { distanceM, feet };
  }
  return best?.feet ?? null;
}

/** Query the FEMA NFHL BFE layer (layer 16) within a small buffer around the point. */
async function getFemaBaseFloodElevation(lat: number, lng: number): Promise<number | null> {
  // Search within a ~500 m buffer to find the nearest BFE contour
  const BUFFER_DEG = 0.005;
  const envelope = {
    xmin: lng - BUFFER_DEG,
    ymin: lat - BUFFER_DEG,
    xmax: lng + BUFFER_DEG,
    ymax: lat + BUFFER_DEG,
  };

  for (const base of FEMA_BFE_ENDPOINTS) {
    try {
      const url = new URL(base);
      url.searchParams.set("geometry", JSON.stringify(envelope));
      url.searchParams.set("geometryType", "esriGeometryEnvelope");
      url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
      url.searchParams.set("inSR", "4326");
      url.searchParams.set("outFields", "ELEV,LEN_UNIT");
      url.searchParams.set("returnGeometry", "true");
      url.searchParams.set("outSR", "4326");
      url.searchParams.set("f", "json");

      return nearestBaseFloodElevationFt(await queryArcGis<BfeFeature>(url.toString()), lat, lng);
    } catch {
      // try next endpoint
    }
  }
  return null;
}

export interface FloodLookup {
  result: FloodZoneResult | null;
  fema: FemaFloodCheck;
}

async function getFemaFloodZone(lat: number, lng: number): Promise<FloodLookup> {
  const answers = FEMA_FLOOD_ENDPOINTS.map((endpoint) => {
    const url = new URL(endpoint);
    url.searchParams.set("geometry", `${lng},${lat}`);
    url.searchParams.set("geometryType", "esriGeometryPoint");
    // Without inSR the service reads lng/lat in the layer's own projection
    // and the point lands nowhere, so FEMA silently returns no zone.
    url.searchParams.set("inSR", "4326");
    url.searchParams.set("spatialRel", "esriSpatialRelIntersects");
    // Only fields in FEMA's published standard for this layer (S_FLD_HAZ_AR).
    // One unknown field makes the server reject the whole query.
    url.searchParams.set("outFields", "FLD_ZONE,ZONE_SUBTY,SFHA_TF");
    url.searchParams.set("returnGeometry", "false");
    url.searchParams.set("f", "json");
    return queryArcGis<FemaFeature>(url.toString());
  });

  const attributes = await Promise.any(
    answers.map(async (answer) => {
      const zones = (await answer)
        .map((feature) => feature.attributes)
        .filter((zone): zone is FemaAttributes => isMappedZone(zone?.FLD_ZONE));
      // On a shared edge both zones come back. Go by the riskier one.
      const zone = zones.find((candidate) => isSpecialFloodHazardArea(candidate)) ?? zones[0];
      if (!zone) throw new Error("No flood zone here.");
      return zone;
    }),
  ).catch(() => null);

  if (!attributes?.FLD_ZONE) {
    const settled = await Promise.allSettled(answers);
    for (const answer of settled) {
      if (answer.status === "rejected") {
        console.warn("[fema]", answer.reason instanceof Error ? answer.reason.message : answer.reason);
      }
    }
    return { result: null, fema: settled.some((answer) => answer.status === "fulfilled") ? "unmapped" : "failed" };
  }

  const floodZone = attributes.FLD_ZONE.trim();
  const subtype = attributes.ZONE_SUBTY?.trim() || null;
  const isSpecialFloodHazard = isSpecialFloodHazardArea(attributes);
  return {
    fema: "mapped",
    result: {
      floodZone,
      isSpecialFloodHazard,
      label: describeFloodZone(floodZone, subtype, isSpecialFloodHazard),
      source: "fema",
      baseFloodElevationFt: isSpecialFloodHazard
        ? await getFemaBaseFloodElevation(lat, lng).catch(() => null)
        : null,
    },
  };
}

function isSpecialFloodHazardArea(zone: FemaAttributes) {
  return zone.SFHA_TF?.trim().toUpperCase() === "T";
}

/** FEMA also draws polygons that say the area was left out of the study. */
function isMappedZone(zone: string | null | undefined) {
  const name = zone?.trim().toUpperCase();
  return Boolean(name) && name !== "AREA NOT INCLUDED" && name !== "NP";
}

// ---------------------------------------------------------------------------
// GloFAS (Global Flood Awareness System) via Open-Meteo — global fallback
// Free, no API key, ~10 km resolution, 7-day ensemble forecast
// ---------------------------------------------------------------------------

type GloFASResponse = {
  daily?: { river_discharge?: (number | null)[] };
};

function classifyDischarge(cms: number): string {
  if (cms > 2000) return "Major";
  if (cms > 500) return "Significant";
  if (cms > 50) return "Moderate";
  return "Low";
}

async function getGloFASContext(lat: number, lng: number): Promise<FloodZoneResult | null> {
  try {
    const url = new URL("https://flood-api.open-meteo.com/v1/flood");
    url.searchParams.set("latitude", lat.toFixed(4));
    url.searchParams.set("longitude", lng.toFixed(4));
    url.searchParams.set("daily", "river_discharge");
    url.searchParams.set("forecast_days", "7");

    const response = await fetchWithTimeout(
      url.toString(),
      { next: { revalidate: 60 * 60 * 6 } },
      EXTERNAL_TIMEOUTS.standard,
    );
    if (!response.ok) return null;

    const data = (await response.json()) as GloFASResponse;
    const values = data.daily?.river_discharge?.filter((v): v is number => v !== null) ?? [];
    if (values.length === 0) return null;

    const peak = Math.max(...values);
    const riskLabel = classifyDischarge(peak);

    return {
      floodZone: "GloFAS",
      isSpecialFloodHazard: false,
      label: `${riskLabel} river discharge — ${peak.toFixed(0)} m³/s peak (7-day forecast)`,
      source: "glofas",
      peakDischargeCms: peak,
      dischargeRiskLabel: riskLabel,
    };
  } catch {
    return null;
  }
}

export async function getFloodZone(lat: number, lng: number): Promise<FloodLookup> {
  const fema = await getFemaFloodZone(lat, lng);
  if (fema.result) return fema;
  return {
    result: await getGloFASContext(lat, lng),
    fema: isInUsTerritory(lat, lng) ? fema.fema : "outside",
  };
}
