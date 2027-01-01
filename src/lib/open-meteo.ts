import { Coordinates, GeodataResult, WeatherForecastDay } from "@/types";
import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { fetchNwsSnapshot, isNwsCoordinate } from "@/lib/nws-forecast";

export type WeatherProvider = "Open-Meteo" | "National Weather Service";

type ForecastResponse = {
  current?: {
    temperature_2m?: number;
    wind_speed_10m?: number;
    weathercode?: number;
    weather_code?: number;
  };
  daily?: {
    time?: string[];
    temperature_2m_mean?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_sum?: number[];
    precipitation_probability_max?: number[];
    weathercode?: number[];
    weather_code?: number[];
    wind_speed_10m_max?: number[];
    uv_index_max?: number[];
    sunrise?: string[];
    sunset?: string[];
  };
};

type AirQualityResponse = {
  current?: {
    us_aqi?: number;
  };
};

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function parseNullableNumber(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function wmoCodeToConditionLabel(code: number | null | undefined): string | null {
  if (code === null || code === undefined || !Number.isFinite(code)) {
    return null;
  }

  if (code === 0) return "Clear sky";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code <= 48) return "Fog";
  if (code <= 55) return "Drizzle";
  if (code <= 57) return "Freezing drizzle";
  if (code <= 65) return "Rain";
  if (code <= 67) return "Freezing rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Rain showers";
  if (code <= 86) return "Snow showers";
  if (code === 95) return "Thunderstorm";
  if (code <= 99) return "Thunderstorm with hail";

  return null;
}

export function wmoCodeToRiskLabel(code: number | undefined): string | null {
  if (typeof code !== "number" || !Number.isFinite(code)) {
    return null;
  }

  if (code >= 95) return "Thunderstorm";
  if (code >= 85) return "Snow showers";
  if (code >= 80) return "Heavy showers";
  if (code >= 71) return "Snowfall";
  if (code >= 66) return "Freezing rain";
  if (code >= 61) return "Rain";
  if (code >= 56) return "Freezing drizzle";
  if (code >= 51) return "Drizzle";
  if (code >= 45) return "Fog";
  if (code <= 3) return null;

  return null;
}

function buildForecastDay(
  index: number,
  daily: NonNullable<ForecastResponse["daily"]>,
): WeatherForecastDay | null {
  const dateString = daily.time?.[index];
  if (!dateString) {
    return null;
  }

  // Parse day-of-week from the ISO date string (YYYY-MM-DD) without timezone shifts
  const [year, month, day] = dateString.split("-").map(Number);
  const localDate = new Date(year, month - 1, day);
  const dayLabel = DAY_LABELS[localDate.getDay()] ?? dateString;
  const weatherCode = parseNullableNumber(daily.weather_code?.[index] ?? daily.weathercode?.[index]);

  return {
    date: dateString,
    dayLabel,
    conditionLabel: wmoCodeToConditionLabel(weatherCode),
    weatherCode,
    highTempC: parseNullableNumber(daily.temperature_2m_max?.[index]),
    lowTempC: parseNullableNumber(daily.temperature_2m_min?.[index]),
    precipitationMm: parseNullableNumber(daily.precipitation_sum?.[index]),
    precipitationProbability: parseNullableNumber(daily.precipitation_probability_max?.[index]),
    windSpeedKph: parseNullableNumber(daily.wind_speed_10m_max?.[index]),
    uvIndex: parseNullableNumber(daily.uv_index_max?.[index]),
    sunrise: daily.sunrise?.[index] ?? null,
    sunset: daily.sunset?.[index] ?? null,
  };
}

export async function fetchClimateSnapshot(coords: Coordinates): Promise<{
  climate: GeodataResult["climate"];
  forecast: WeatherForecastDay[];
  /** Who the weather came from, or null when no one answered. */
  provider: WeatherProvider | null;
}> {
  const [forecastResult, airQualityResult] = await Promise.allSettled([
    fetchWithTimeout(
      `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,wind_speed_10m,weather_code&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code,wind_speed_10m_max,uv_index_max,sunrise,sunset&timezone=auto&forecast_days=7`,
      // Not the long-lived fetch cache: it kept serving days-old forecasts.
      // The 1-hour geodata cache already limits how often we ask.
      { cache: "no-store" },
      EXTERNAL_TIMEOUTS.fast,
    ).then(async (response) => {
      if (!response.ok) {
        const body = await response.text().catch(() => "");
        console.warn(`[open-meteo] forecast status=${response.status} body=${body.slice(0, 200)}`);
        throw new Error("Forecast request failed.");
      }

      return (await response.json()) as ForecastResponse;
    }),
    fetchWithTimeout(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${coords.lat}&longitude=${coords.lng}&current=us_aqi&timezone=auto`,
      // Not the long-lived fetch cache: it kept serving days-old forecasts.
      // The 1-hour geodata cache already limits how often we ask.
      { cache: "no-store" },
      EXTERNAL_TIMEOUTS.fast,
    ).then(async (response) => {
      if (!response.ok) {
        throw new Error("Air-quality request failed.");
      }

      return (await response.json()) as AirQualityResponse;
    }),
  ]);

  const forecastData = forecastResult.status === "fulfilled" ? forecastResult.value : undefined;
  const airQuality =
    airQualityResult.status === "fulfilled" ? airQualityResult.value : undefined;
  const averageTemp = parseNullableNumber(forecastData?.daily?.temperature_2m_mean?.[0]);
  const weatherRiskLabels = Array.from(
    new Set(
      [
        wmoCodeToRiskLabel(forecastData?.current?.weather_code ?? forecastData?.current?.weathercode),
        wmoCodeToRiskLabel(forecastData?.daily?.weather_code?.[0] ?? forecastData?.daily?.weathercode?.[0]),
        wmoCodeToRiskLabel(forecastData?.daily?.weather_code?.[1] ?? forecastData?.daily?.weathercode?.[1]),
      ].filter((value): value is string => Boolean(value)),
    ),
  );

  const daily = forecastData?.daily;
  const forecastDays: WeatherForecastDay[] = daily
    ? Array.from({ length: Math.min(7, daily.time?.length ?? 0) }, (_, i) =>
        buildForecastDay(i, daily),
      ).filter((day): day is WeatherForecastDay => day !== null)
    : [];

  const airQualityIndex = parseNullableNumber(airQuality?.current?.us_aqi);

  if (forecastDays.length === 0 && parseNullableNumber(forecastData?.current?.temperature_2m) === null) {
    // Open-Meteo gave us nothing. In the US, the National Weather Service can stand in.
    if (isNwsCoordinate(coords)) {
      try {
        const nws = await fetchNwsSnapshot(coords);
        if (nws.forecast.length > 0 || nws.climate.currentTempC !== null) {
          return {
            climate: { ...nws.climate, airQualityIndex },
            forecast: nws.forecast,
            provider: "National Weather Service",
          };
        }
      } catch (error) {
        console.warn("[nws] backup forecast failed:", error instanceof Error ? error.message : error);
      }
    }
  }

  const answered = forecastDays.length > 0 || parseNullableNumber(forecastData?.current?.temperature_2m) !== null;

  return {
    provider: answered ? "Open-Meteo" : null,
    climate: {
      currentTempC: parseNullableNumber(forecastData?.current?.temperature_2m),
      averageTempC: averageTemp,
      dailyHighTempC: parseNullableNumber(forecastData?.daily?.temperature_2m_max?.[0]),
      dailyLowTempC: parseNullableNumber(forecastData?.daily?.temperature_2m_min?.[0]),
      // Today's, against the usual 18 C base.
      coolingDegreeDays: averageTemp === null ? null : Number(Math.max(averageTemp - 18, 0).toFixed(1)),
      precipitationMm: parseNullableNumber(forecastData?.daily?.precipitation_sum?.[0]),
      windSpeedKph: parseNullableNumber(forecastData?.current?.wind_speed_10m),
      airQualityIndex,
      weatherRiskSummary: weatherRiskLabels.length
        ? `${weatherRiskLabels.join(", ")} conditions expected`
        : null,
    },
    forecast: forecastDays,
  };
}
