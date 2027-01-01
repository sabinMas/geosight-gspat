import { calculateDistanceKm } from "@/lib/nearby-places";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { AirQualityResult } from "@/types";

const OPENAQ_BASE_URL = "https://api.openaq.org/v3";
/** The most OpenAQ allows. A larger radius is rejected, which used to leave every spot without a station. */
const OPENAQ_MAX_RADIUS_METERS = 25_000;
/** OpenAQ can't sort by distance, so a full page might not hold the nearest station. */
const LOCATION_LIMIT = 100;
const DENSE_AREA_RADIUS_METERS = 5_000;
/** OpenAQ keeps a station's last value forever, so an old one is skipped. */
const MAX_READING_AGE_MS = 3 * 60 * 60 * 1000;
/** Nearest stations to try before giving up, one request each. */
const STATIONS_TO_TRY = 3;

type OpenAqLocation = {
  id?: number;
  name?: string | null;
  coordinates?: {
    latitude?: number | null;
    longitude?: number | null;
  };
  sensors?: Array<{
    id?: number | null;
    parameter?: {
      name?: string | null;
    };
  }>;
  datetimeLast?: { utc?: string | null } | null;
};

type OpenAqLocationsResponse = {
  results?: OpenAqLocation[];
};

type OpenAqLatestResult = {
  value?: number | null;
  datetime?: { utc?: string | null } | null;
  sensorsId?: number | null;
  sensor?: {
    id?: number | null;
    parameter?: {
      name?: string | null;
    };
  };
  parameter?: {
    name?: string | null;
  };
};

type OpenAqLatestResponse = {
  results?: OpenAqLatestResult[];
};

function getHeaders() {
  const apiKey = process.env.OPENAQ_API_KEY?.trim();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (apiKey) {
    headers["X-API-Key"] = apiKey;
  }

  return headers;
}

function asFiniteNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const CATEGORIES = [
  "Good",
  "Moderate",
  "Unhealthy for Sensitive Groups",
  "Unhealthy",
  "Very Unhealthy",
  "Hazardous",
] as const;

/** Upper ends of the EPA's AQI categories in ug/m3. PM2.5 as revised in 2024 (40 CFR 58, appendix G). */
const PM25_BREAKPOINTS = [9.0, 35.4, 55.4, 125.4, 225.4];
const PM10_BREAKPOINTS = [54, 154, 254, 354, 424];

function categoryIndex(value: number, breakpoints: number[]) {
  const index = breakpoints.findIndex((limit) => value <= limit);
  return index === -1 ? breakpoints.length : index;
}

/** The worse of the two, as the AQI does: clean PM2.5 doesn't cancel out a dust storm. */
export function toAqiCategory(pm25: number | null, pm10: number | null): AirQualityResult["aqiCategory"] {
  return CATEGORIES[
    Math.max(
      // The EPA drops extra decimals before comparing.
      pm25 === null ? 0 : categoryIndex(Math.floor(pm25 * 10) / 10, PM25_BREAKPOINTS),
      pm10 === null ? 0 : categoryIndex(Math.floor(pm10), PM10_BREAKPOINTS),
    )
  ];
}

/** Throws when OpenAQ doesn't answer, so a failure is never shown as "no station nearby". */
async function getJson<T>(path: string): Promise<T> {
  const response = await fetchWithTimeout(
    `${OPENAQ_BASE_URL}${path}`,
    {
      headers: getHeaders(),
      next: { revalidate: 60 * 30 },
    },
    EXTERNAL_TIMEOUTS.standard,
  );
  if (!response.ok) {
    console.warn(`[openaq] HTTP ${response.status}${response.status === 401 ? " (is OPENAQ_API_KEY set?)" : ""}`);
    throw new Error(`OpenAQ answered HTTP ${response.status}.`);
  }
  return (await response.json()) as T;
}

async function fetchLocations(lat: number, lng: number, radiusMeters: number): Promise<OpenAqLocation[]> {
  const payload = await getJson<OpenAqLocationsResponse>(
    `/locations?coordinates=${lat},${lng}&radius=${radiusMeters}&limit=${LOCATION_LIMIT}`,
  );
  if (!Array.isArray(payload.results)) throw new Error("OpenAQ answered without a station list.");
  return payload.results;
}

type Pollutant = "pm25" | "pm10";

function toPollutant(name: string | null | undefined): Pollutant | null {
  const normalized = name?.trim().toLowerCase();
  if (normalized === "pm25" || normalized === "pm2.5") return "pm25";
  return normalized === "pm10" ? "pm10" : null;
}

function isRecent(utc: string | null | undefined, now: number) {
  const at = Date.parse(utc ?? "");
  return Number.isFinite(at) && now - at <= MAX_READING_AGE_MS;
}

interface Station {
  id: number;
  name: string;
  distanceKm: number;
  sensors: Map<number, Pollutant>;
}

/** Stations that measure particles and have reported lately, nearest first. */
function toStations(locations: OpenAqLocation[], lat: number, lng: number, now: number): Station[] {
  const stations = new Map<number, Station>();
  for (const location of locations) {
    const id = asFiniteNumber(location.id);
    const stationLat = asFiniteNumber(location.coordinates?.latitude);
    const stationLng = asFiniteNumber(location.coordinates?.longitude);
    if (id === null || stationLat === null || stationLng === null) continue;
    // A missing date is checked on the readings themselves.
    if (location.datetimeLast?.utc && !isRecent(location.datetimeLast.utc, now)) continue;

    const sensors = new Map<number, Pollutant>();
    for (const sensor of location.sensors ?? []) {
      const sensorId = asFiniteNumber(sensor.id);
      const pollutant = toPollutant(sensor.parameter?.name);
      if (sensorId !== null && pollutant) sensors.set(sensorId, pollutant);
    }
    if (sensors.size === 0) continue;

    stations.set(id, {
      id,
      name: location.name?.trim() || "Nearest OpenAQ station",
      distanceKm: Number(calculateDistanceKm({ lat, lng }, { lat: stationLat, lng: stationLng }).toFixed(1)),
      sensors,
    });
  }
  return Array.from(stations.values()).sort((a, b) => a.distanceKm - b.distanceKm);
}

/** The newest usable PM2.5 and PM10 at one station, or null when it has none from the last few hours. */
async function readStation(station: Station, now: number): Promise<AirQualityResult | null> {
  const latest = await getJson<OpenAqLatestResponse>(`/locations/${station.id}/latest?limit=100`);
  const newest: Partial<Record<Pollutant, { value: number; at: number }>> = {};

  for (const result of latest.results ?? []) {
    const pollutant =
      toPollutant(result.parameter?.name ?? result.sensor?.parameter?.name) ??
      station.sensors.get(asFiniteNumber(result.sensorsId) ?? NaN);
    const value = asFiniteNumber(result.value);
    // Broken sensors report negative values, often -999.
    if (!pollutant || value === null || value < 0 || !isRecent(result.datetime?.utc, now)) continue;
    const at = Date.parse(result.datetime?.utc ?? "");
    const current = newest[pollutant];
    if (!current || at > current.at) newest[pollutant] = { value, at };
  }

  const readings = Object.values(newest);
  if (readings.length === 0) return null;
  const pm25 = newest.pm25?.value ?? null;
  const pm10 = newest.pm10?.value ?? null;
  return {
    stationName: station.name,
    pm25,
    pm10,
    aqiCategory: toAqiCategory(pm25, pm10),
    distanceKm: station.distanceKm,
    // The older of the two, so the time shown is never newer than a number beside it.
    measuredAt: new Date(Math.min(...readings.map((reading) => reading.at))).toISOString(),
  };
}

/** Null means OpenAQ answered and has no recent particle reading within 25 km. Throws when it didn't answer. */
export async function getAirQuality(
  lat: number,
  lng: number,
  now: number = Date.now(),
): Promise<AirQualityResult | null> {
  const locations = await fetchLocations(lat, lng, OPENAQ_MAX_RADIUS_METERS);
  if (locations.length >= LOCATION_LIMIT) {
    locations.push(...(await fetchLocations(lat, lng, DENSE_AREA_RADIUS_METERS)));
  }

  const stations = toStations(locations, lat, lng, now).slice(0, STATIONS_TO_TRY);
  let failure: unknown = null;
  for (const station of stations) {
    try {
      const reading = await readStation(station, now);
      if (reading) return reading;
    } catch (error) {
      failure = error;
    }
  }
  if (failure) throw failure;
  return null;
}
