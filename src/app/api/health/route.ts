import { fetchOverpass } from "@/lib/overpass";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { FIRMS_ACTIVE_SOURCES, isFirmsSourceCurrent } from "@/lib/nasa-firms";

interface ProviderStatus {
  status: "ok" | "slow" | "down";
  latency_ms: number;
  last_check: string;
  error?: string;
}

interface HealthResponse {
  overall_status: "healthy" | "degraded" | "down";
  providers: Record<string, ProviderStatus>;
  timestamp: string;
  cache_age_seconds: number;
}

// In-memory cache with timestamp
let cachedHealth: { data: HealthResponse; timestamp: number } | null = null;
const CACHE_DURATION_MS = 30_000; // 30 second cache

async function checkProviderHealth(
  name: string,
  checkFn: () => Promise<number>,
): Promise<ProviderStatus> {
  const start = Date.now();
  try {
    const latency = await Promise.race([
      checkFn(),
      new Promise<number>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), 3000),
      ),
    ]);

    const duration = Date.now() - start;

    return {
      status: duration > 2000 ? "slow" : "ok",
      latency_ms: duration,
      last_check: new Date().toISOString(),
    };
  } catch (error) {
    const duration = Date.now() - start;
    return {
      status: "down",
      latency_ms: duration,
      last_check: new Date().toISOString(),
      error: error instanceof Error ? error.message : "unknown error",
    };
  }
}

async function buildHealthStatus(): Promise<HealthResponse> {
  const providers: Record<string, ProviderStatus> = {};

  // Check critical data providers asynchronously
  const checks: Array<[string, () => Promise<number>]> = [
    // Terrain
    ["usgs-elevation", () => checkUSGSElevation()],
    ["open-topo-data", () => checkOpenTopoData()],

    // Weather
    ["open-meteo", () => checkOpenMeteo()],
    ["nws-alerts", () => checkNwsAlerts()],

    // Hazards
    ["usgs-earthquakes", () => checkUSGSEarthquakes()],
    ["gdacs-alerts", () => checkGDACSAlerts()],

    // Land/Coverage
    ["osm", () => checkOpenStreetMap()],
    ["overpass", () => checkOverpass()],

    // Seismic
    ["usgs-seismic", () => checkUSGSSeismic()],
  ];

  const firmsKey = process.env.NASA_FIRMS_MAP_KEY;
  if (firmsKey) {
    checks.push(["nasa-firms", () => checkFirms(firmsKey)]);
  }

  await Promise.all(
    checks.map(async ([name, checkFn]) => {
      providers[name] = await checkProviderHealth(name, checkFn);
    }),
  );

  // Determine overall status
  const statuses = Object.values(providers).map((p) => p.status);
  const downCount = statuses.filter((s) => s === "down").length;
  const slowCount = statuses.filter((s) => s === "slow").length;

  let overall_status: "healthy" | "degraded" | "down";
  if (downCount > statuses.length / 2) {
    overall_status = "down";
  } else if (downCount > 0 || slowCount > 2) {
    overall_status = "degraded";
  } else {
    overall_status = "healthy";
  }

  return {
    overall_status,
    providers,
    timestamp: new Date().toISOString(),
    cache_age_seconds: 0,
  };
}

const HEALTH_USER_AGENT = "GeoSight/2.0 (+https://geosight-gspat.vercel.app)";

/**
 * Calls a provider and returns the latency. A 4xx/5xx answer counts as down:
 * a rate-limited or broken provider is not "ok" just because it replied.
 */
async function probe(label: string, url: string, init: RequestInit = {}): Promise<number> {
  const start = Date.now();
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { "User-Agent": HEALTH_USER_AGENT, ...(init.headers ?? {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    throw new Error(`${label} unreachable`);
  }
  if (!response.ok) {
    throw new Error(`${label} answered HTTP ${response.status}`);
  }
  // Drain the body so the connection is released.
  await response.arrayBuffer().catch(() => undefined);
  return Date.now() - start;
}

// The same endpoints the brief uses, so "ok" means the brief can get data.
const checkUSGSElevation = () =>
  probe(
    "USGS elevation",
    "https://epqs.nationalmap.gov/v1/json?x=-120&y=38&units=Meters&wkid=4326&includeDate=false",
  );

const checkOpenTopoData = () =>
  probe("OpenTopoData", "https://api.opentopodata.org/v1/srtm90m?locations=38,-120");

const checkOpenMeteo = () =>
  probe(
    "Open-Meteo",
    "https://api.open-meteo.com/v1/forecast?latitude=38&longitude=-120&current=temperature_2m",
  );

const checkNwsAlerts = () =>
  probe("NWS alerts", "https://api.weather.gov/alerts/active?point=38,-120", {
    headers: { Accept: "application/geo+json" },
  });

const checkUSGSEarthquakes = () =>
  probe(
    "USGS earthquakes",
    "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=1&minmagnitude=4",
  );

const checkGDACSAlerts = () => probe("GDACS", "https://www.gdacs.org/gdacsapi/api/Events/geteventlist/events4app");

const checkOpenStreetMap = () =>
  probe("OpenStreetMap", "https://api.openstreetmap.org/api/0.6/capabilities");

/**
 * Asks the servers the app uses for one map node, the way the app asks. The
 * status pages can say "ok" while queries fail, so this runs a real query. One
 * working server is enough, because lookups move on to the next one.
 */
const checkOverpass = async () => {
  const start = Date.now();
  const seattle = { lat: 47.6, lng: -122.3 };
  await fetchOverpass("[out:json][timeout:3];node(1);out ids;", 0, { near: seattle, hedgeMs: 700 });
  return Date.now() - start;
};

const checkUSGSSeismic = () =>
  probe(
    "USGS seismic design maps",
    "https://earthquake.usgs.gov/ws/designmaps/asce7-22.json?latitude=38&longitude=-120&riskCategory=II&siteClass=D&title=GeoSight%20health",
  );

/**
 * FIRMS keeps answering for a satellite that has been switched off, with empty
 * tables, so this looks at the newest date each one has instead of the status.
 * The messages never include the URL, which holds the key.
 */
async function checkFirms(apiKey: string): Promise<number> {
  const start = Date.now();
  let csv: string;
  try {
    const response = await fetch(
      `https://firms.modaps.eosdis.nasa.gov/api/data_availability/csv/${apiKey}/ALL`,
      {
        headers: { "User-Agent": HEALTH_USER_AGENT },
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      },
    );
    csv = response.ok ? await response.text() : "";
  } catch {
    throw new Error("NASA FIRMS unreachable");
  }
  const stale = FIRMS_ACTIVE_SOURCES.filter((source) => !isFirmsSourceCurrent(csv, source, new Date()));
  if (stale.length > 0) {
    throw new Error(`NASA FIRMS has no recent data from ${stale.join(" or ")}`);
  }
  return Date.now() - start;
}

export async function GET() {
  try {
    // Check cache
    const now = Date.now();
    if (cachedHealth && now - cachedHealth.timestamp < CACHE_DURATION_MS) {
      const cached = cachedHealth.data;
      return NextResponse.json(
        {
          ...cached,
          cache_age_seconds: Math.floor((now - cachedHealth.timestamp) / 1000),
        },
        {
          headers: {
            "Cache-Control": "public, max-age=30",
            "Content-Type": "application/json",
          },
        },
      );
    }

    // Build fresh status
    const health = await buildHealthStatus();
    cachedHealth = { data: health, timestamp: now };

    return NextResponse.json(health, {
      headers: {
        "Cache-Control": "public, max-age=30",
        "Content-Type": "application/json",
      },
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        route: "health",
      },
    });

    return NextResponse.json(
      {
        overall_status: "down",
        providers: {},
        timestamp: new Date().toISOString(),
        cache_age_seconds: 0,
        error: "Health check failed",
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-cache",
          "Content-Type": "application/json",
        },
      },
    );
  }
}
