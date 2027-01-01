import type { GeodataResult, NwsAlertItem, WeatherForecastDay } from "@/types";

/**
 * The earliest calendar date that can still be "today" somewhere on Earth.
 * Forecast dates are local to the spot and we don't know its time zone here,
 * so anything before this date is in the past for every spot.
 */
export function earliestLocalToday(now: Date): string {
  return new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function isForecastStale(forecast: WeatherForecastDay[], now: Date): boolean {
  return forecast.length > 0 && forecast[0].date < earliestLocalToday(now);
}

export function isAlertOver(alert: Pick<NwsAlertItem, "ends" | "expires">, now: Date): boolean {
  const end = alert.ends ?? alert.expires;
  return Boolean(end) && Date.parse(end as string) <= now.getTime();
}

/**
 * Today's cooling degree days, worked out again from today's average. Briefs
 * saved before January 2027 hold a figure about 18 times too high.
 */
function withTodaysCooling(geodata: GeodataResult): GeodataResult {
  const { climate } = geodata;
  if (!climate || typeof climate.coolingDegreeDays !== "number") return geodata;
  const coolingDegreeDays = coolingDegreeDaysFor(climate.averageTempC);
  return coolingDegreeDays === climate.coolingDegreeDays
    ? geodata
    : { ...geodata, climate: { ...climate, coolingDegreeDays } };
}

/** Against the usual 18 C base. */
export function coolingDegreeDaysFor(averageTempC: number | null): number | null {
  return averageTempC === null ? null : Number(Math.max(averageTempC - 18, 0).toFixed(1));
}

/**
 * Drops forecast days and weather alerts that are already over, and the
 * "current" reading when it came with an out-of-date forecast. A cached
 * response can be days old; old weather shown as live is worse than none.
 */
export function withFreshWeather(geodata: GeodataResult, now: Date = new Date()): GeodataResult {
  const forecast = geodata.weatherForecast ?? [];
  const stale = isForecastStale(forecast, now);
  // An out-of-date forecast is dropped whole, so the phone asks for a fresh one.
  const freshDays = stale ? [] : forecast;
  geodata = withTodaysCooling(geodata);

  const alerts = geodata.weatherAlerts?.alerts ?? [];
  const activeAlerts = alerts.filter((alert) => !isAlertOver(alert, now));

  if (!stale && activeAlerts.length === alerts.length) {
    return geodata;
  }

  return {
    ...geodata,
    weatherForecast: freshDays,
    climate: stale
      ? {
          ...geodata.climate,
          currentTempC: null,
          windSpeedKph: null,
          averageTempC: null,
          dailyHighTempC: null,
          dailyLowTempC: null,
          coolingDegreeDays: null,
          precipitationMm: null,
          weatherRiskSummary: null,
        }
      : geodata.climate,
    weatherAlerts: geodata.weatherAlerts
      ? {
          ...geodata.weatherAlerts,
          alerts: activeAlerts,
          totalAlerts: activeAlerts.length,
          extremeOrSevere: activeAlerts.filter((a) => a.severity === "Extreme" || a.severity === "Severe").length,
        }
      : geodata.weatherAlerts,
  };
}
