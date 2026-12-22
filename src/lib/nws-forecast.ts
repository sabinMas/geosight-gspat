import { Coordinates, GeodataResult, WeatherForecastDay } from "@/types";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { isInUsTerritory } from "@/lib/us-territory";

/**
 * Backup forecast from the US National Weather Service, used when Open-Meteo
 * answers with nothing (most often its per-address limit). NWS covers the US
 * and its territories only, and has no air quality or sunrise times.
 */

type NwsPeriod = {
  startTime?: string;
  isDaytime?: boolean;
  temperature?: number | null;
  temperatureUnit?: string;
  windSpeed?: string | null;
  shortForecast?: string | null;
  probabilityOfPrecipitation?: { value?: number | null } | null;
};

type NwsForecastResponse = { properties?: { periods?: NwsPeriod[] } };
type NwsPointResponse = { properties?: { forecast?: string; forecastHourly?: string } };

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const NWS_HOST = "https://api.weather.gov/";

export function isNwsCoordinate(coords: Coordinates) {
  // Lower 48, Alaska, Hawaii, Puerto Rico and the US Virgin Islands.
  return isInUsTerritory(coords.lat, coords.lng);
}

function toCelsius(value: number | null | undefined, unit: string | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return unit === "C" ? value : Math.round(((value - 32) * 5) / 9 * 10) / 10;
}

/** "5 to 15 mph" or "10 mph" -> the largest number, in km/h. */
export function parseNwsWindKph(value: string | null | undefined) {
  if (!value) return null;
  const numbers = value.match(/\d+(\.\d+)?/g)?.map(Number) ?? [];
  if (numbers.length === 0) return null;
  const top = Math.max(...numbers);
  const kph = /km\/h/i.test(value) ? top : top * 1.609344;
  return Math.round(kph * 10) / 10;
}

function localDate(startTime: string | undefined) {
  return startTime && /^\d{4}-\d{2}-\d{2}/.test(startTime) ? startTime.slice(0, 10) : null;
}

/** Pairs NWS day and night periods into one entry per local date. */
export function nwsPeriodsToDays(periods: NwsPeriod[]): WeatherForecastDay[] {
  const days = new Map<string, WeatherForecastDay>();
  for (const period of periods) {
    const date = localDate(period.startTime);
    if (!date) continue;
    const [year, month, day] = date.split("-").map(Number);
    const existing =
      days.get(date) ??
      ({
        date,
        dayLabel: DAY_LABELS[new Date(year, month - 1, day).getDay()] ?? date,
        conditionLabel: null,
        weatherCode: null,
        highTempC: null,
        lowTempC: null,
        precipitationMm: null,
        precipitationProbability: null,
        windSpeedKph: null,
        uvIndex: null,
        sunrise: null,
        sunset: null,
      } satisfies WeatherForecastDay);
    const temp = toCelsius(period.temperature, period.temperatureUnit);
    if (period.isDaytime) {
      existing.highTempC = temp;
      existing.conditionLabel = period.shortForecast ?? existing.conditionLabel;
    } else {
      existing.lowTempC = temp;
      existing.conditionLabel = existing.conditionLabel ?? period.shortForecast ?? null;
    }
    const chance = period.probabilityOfPrecipitation?.value;
    if (typeof chance === "number") {
      existing.precipitationProbability = Math.max(existing.precipitationProbability ?? 0, chance);
    }
    const wind = parseNwsWindKph(period.windSpeed);
    if (wind !== null) {
      existing.windSpeedKph = Math.max(existing.windSpeedKph ?? 0, wind);
    }
    days.set(date, existing);
  }
  return Array.from(days.values()).slice(0, 7);
}

async function getJson<T>(url: string): Promise<T> {
  if (!url.startsWith(NWS_HOST)) {
    throw new Error("Unexpected NWS address.");
  }
  const headers: Record<string, string> = { Accept: "application/geo+json" };
  if (typeof window === "undefined") {
    // NWS asks server-side callers to name their app.
    headers["User-Agent"] = "GeoSight (geosight.earth)";
  }
  const response = await fetchWithTimeout(url, { headers, cache: "no-store" }, EXTERNAL_TIMEOUTS.fast);
  if (!response.ok) {
    throw new Error(`NWS request failed with ${response.status}.`);
  }
  return (await response.json()) as T;
}

export async function fetchNwsSnapshot(coords: Coordinates): Promise<{
  climate: GeodataResult["climate"];
  forecast: WeatherForecastDay[];
}> {
  const point = await getJson<NwsPointResponse>(
    `${NWS_HOST}points/${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`,
  );
  const forecastUrl = point.properties?.forecast;
  const hourlyUrl = point.properties?.forecastHourly;
  if (!forecastUrl) {
    throw new Error("NWS has no forecast for this point.");
  }
  const [daily, hourly] = await Promise.allSettled([
    getJson<NwsForecastResponse>(forecastUrl),
    hourlyUrl ? getJson<NwsForecastResponse>(hourlyUrl) : Promise.reject(new Error("No hourly forecast.")),
  ]);
  if (daily.status === "rejected" && hourly.status === "rejected") {
    throw daily.reason instanceof Error ? daily.reason : new Error("NWS forecast failed.");
  }
  const forecast = daily.status === "fulfilled" ? nwsPeriodsToDays(daily.value.properties?.periods ?? []) : [];
  const now = hourly.status === "fulfilled" ? hourly.value.properties?.periods?.[0] : undefined;
  const today = forecast[0];

  return {
    climate: {
      currentTempC: toCelsius(now?.temperature, now?.temperatureUnit),
      averageTempC:
        today && today.highTempC !== null && today.lowTempC !== null
          ? Math.round(((today.highTempC + today.lowTempC) / 2) * 10) / 10
          : null,
      dailyHighTempC: today?.highTempC ?? null,
      dailyLowTempC: today?.lowTempC ?? null,
      coolingDegreeDays: null,
      precipitationMm: null,
      windSpeedKph: parseNwsWindKph(now?.windSpeed),
      airQualityIndex: null,
      weatherRiskSummary: null,
    },
    forecast,
  };
}
