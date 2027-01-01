import type { GeodataResult, NwsAlertItem, WeatherForecastDay } from "@/types";
import { isAlertOver } from "@/lib/weather-freshness";

/**
 * What GeoSight can honestly say about the weather at a spot. A missing alert
 * check or forecast is never worded as an all-clear.
 */

/** An alert check older than this says nothing about now. */
const ALERT_CHECK_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const OUTLOOK_DAYS = 3;
const VERY_COLD_C = -18; // 0°F
const VERY_HOT_C = 35; // 95°F
const STRONG_WIND_KPH = 50; // 31 mph, where NWS wind advisories start

const HEAVY_RAIN_MM = 25; // about an inch in a day
/** Open-Meteo's codes for heavy rain and violent showers, which it labels only "Rain" and "Rain showers". */
const HEAVY_RAIN_CODES = [65, 82];

const STORM_WORDS =
  /thunder|t-storm|hail|snow|blizzard|sleet|\bice\b|icy|freezing|tornado|hurricane|tropical|heavy rain|wintry/i;

export type AlertCheck =
  | { state: "active"; alerts: NwsAlertItem[] }
  /** Asked, and there are none. */
  | { state: "none" }
  /** A US spot where the check failed or is too old to trust. */
  | { state: "unchecked" }
  /** NWS only covers the US. */
  | { state: "outside" };

export function checkWeatherAlerts(geodata: GeodataResult, now: Date = new Date()): AlertCheck {
  const source = geodata.sources?.weatherAlerts;
  const active = (geodata.weatherAlerts?.alerts ?? []).filter((alert) => !isAlertOver(alert, now));
  if (active.length > 0) return { state: "active", alerts: active };
  if (source?.status === "unavailable") return { state: "outside" };
  // "limited" with a summary means an earlier check worked and the latest one didn't.
  if (!geodata.weatherAlerts || source?.status === "limited") return { state: "unchecked" };
  const checkedAt = Date.parse(source?.lastUpdated ?? "");
  if (Number.isFinite(checkedAt) && now.getTime() - checkedAt > ALERT_CHECK_MAX_AGE_MS) {
    return { state: "unchecked" };
  }
  return { state: "none" };
}

/** "Winter Storm Warning and 2 more" */
export function alertHeadline(alerts: NwsAlertItem[]): string {
  return alerts.length > 1 ? `${alerts[0].event} and ${alerts.length - 1} more` : alerts[0].event;
}

export const ALERTS_UNCHECKED =
  "Couldn't check National Weather Service alerts just now. Look at weather.gov before you go.";
export const ALERTS_OUTSIDE = "Official weather alerts aren't checked outside the US.";

function bothUnits(celsius: number) {
  return `${Math.round(celsius)}°C (${Math.round((celsius * 9) / 5 + 32)}°F)`;
}

/** "Heavy Snow", "Heavy rain, about 70 mm (2.8 in)", or null for a day without a storm. */
function stormOn(day: WeatherForecastDay): string | null {
  const label = day.conditionLabel?.trim();
  if (label && STORM_WORDS.test(label)) return label;
  const mm = day.precipitationMm ?? 0;
  if (mm >= HEAVY_RAIN_MM) return `Heavy rain, about ${Math.round(mm)} mm (${(mm / 25.4).toFixed(1)} in)`;
  return HEAVY_RAIN_CODES.includes(day.weatherCode ?? -1) ? "Heavy rain" : null;
}

/** Storms, heavy rain, extreme temperatures and strong wind in the next few days. Null when there is no forecast. */
export function weatherConcerns(
  geodata: Pick<GeodataResult, "weatherForecast"> & {
    climate?: Pick<GeodataResult["climate"], "currentTempC" | "windSpeedKph"> | null;
  },
): string[] | null {
  const days = (geodata.weatherForecast ?? []).slice(0, OUTLOOK_DAYS);
  const nowC = geodata.climate?.currentTempC ?? null;
  // A reading for right now says nothing about the storm due tonight.
  if (days.length === 0) return null;

  const concerns: string[] = [];
  days.forEach((day, index) => {
    const storm = stormOn(day);
    if (storm) concerns.push(`${index === 0 ? "Today" : day.dayLabel}: ${storm}`);
  });

  const known = (values: Array<number | null | undefined>) =>
    values.filter((value): value is number => typeof value === "number");
  const temps = known([nowC, ...days.flatMap((day) => [day.highTempC, day.lowTempC])]);
  const coldest = temps.length > 0 ? Math.min(...temps) : null;
  const hottest = temps.length > 0 ? Math.max(...temps) : null;
  if (coldest !== null && coldest <= VERY_COLD_C) concerns.push(`Very cold, down to ${bothUnits(coldest)}`);
  if (hottest !== null && hottest >= VERY_HOT_C) concerns.push(`Very hot, up to ${bothUnits(hottest)}`);

  const winds = known([geodata.climate?.windSpeedKph, ...days.map((day) => day.windSpeedKph)]);
  const windiest = winds.length > 0 ? Math.max(...winds) : null;
  if (windiest !== null && windiest >= STRONG_WIND_KPH) {
    concerns.push(`Strong wind, up to ${Math.round(windiest)} km/h (${Math.round(windiest * 0.621371)} mph)`);
  }
  return concerns;
}

/** The forecast in one line, for a place whose alerts are told apart from it. */
export function describeForecast(concerns: string[] | null): string {
  if (concerns === null) return "Couldn't get a forecast just now.";
  return concerns.length > 0
    ? `In the next ${OUTLOOK_DAYS} days: ${concerns.join(". ")}.`
    : `No storms, heavy rain, extreme temperatures or strong wind in the next ${OUTLOOK_DAYS} days of forecast.`;
}

/** The "Weather" line on the hazard card: alerts first, then the forecast, and always what wasn't checked. */
export function describeWeatherRisk(
  geodata: GeodataResult | null,
  now: Date = new Date(),
): { value: string; detail: string } {
  if (!geodata) return { value: "Not loaded yet", detail: "Weather and alerts for this spot haven't loaded." };

  const alerts = checkWeatherAlerts(geodata, now);
  const concerns = weatherConcerns(geodata);
  const forecastText = describeForecast(concerns);

  if (alerts.state === "active") {
    const headline = alerts.alerts[0].headline?.trim();
    return {
      value: alertHeadline(alerts.alerts),
      detail: `${headline ? `${headline}.` : "From the National Weather Service."} ${forecastText}`,
    };
  }

  const alertText =
    alerts.state === "none"
      ? "No National Weather Service alerts for this spot."
      : alerts.state === "outside"
        ? ALERTS_OUTSIDE
        : ALERTS_UNCHECKED;
  const value =
    concerns !== null && concerns.length > 0
      ? concerns[0]
      : alerts.state === "unchecked"
        ? "Couldn't check alerts"
        : concerns === null
          ? "Couldn't check the forecast"
          : "No storms in the forecast";
  return { value, detail: `${alertText} ${forecastText}` };
}
