import { earliestLocalToday, isForecastStale, withFreshWeather } from "@/lib/weather-freshness";
import { needsDeviceWeather } from "@/lib/weather-fallback";
import type { GeodataResult } from "@/types";

function day(date: string) {
  return {
    date,
    dayLabel: "Fri",
    conditionLabel: "Snow",
    weatherCode: 71,
    highTempC: -4,
    lowTempC: -7,
    precipitationMm: 3,
    precipitationProbability: 90,
    windSpeedKph: 18,
    uvIndex: 1,
  };
}

function geodata(dates: string[], alertEnds: string[] = []): GeodataResult {
  return {
    climate: {
      currentTempC: -1.5,
      averageTempC: -5,
      dailyHighTempC: -4,
      dailyLowTempC: -7,
      coolingDegreeDays: 0,
      precipitationMm: 3,
      windSpeedKph: 19,
      airQualityIndex: 12,
      weatherRiskSummary: "Snowfall conditions expected",
    },
    weatherForecast: dates.map(day),
    weatherAlerts: {
      totalAlerts: alertEnds.length,
      extremeOrSevere: alertEnds.length,
      alerts: alertEnds.map((ends, i) => ({
        id: `a${i}`,
        event: "Winter Storm Warning",
        severity: "Severe",
        urgency: "Expected",
        areaDesc: "",
        headline: null,
        effective: null,
        expires: ends,
        ends,
        url: null,
      })),
    },
  } as unknown as GeodataResult;
}

// Monday Dec 21, 2026, 11:13 AM in Seattle.
const now = new Date("2026-12-21T19:13:00Z");

describe("weather freshness", () => {
  it("treats a day as past only once it's over everywhere", () => {
    expect(earliestLocalToday(now)).toBe("2026-12-21");
    expect(earliestLocalToday(new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-20");
  });

  it("leaves a current forecast alone", () => {
    const data = geodata(["2026-12-21", "2026-12-22"]);
    expect(isForecastStale(data.weatherForecast, now)).toBe(false);
    expect(withFreshWeather(data, now)).toBe(data);
  });

  it("corrects the cooling figure in a brief saved before it was fixed", () => {
    const old = geodata(["2026-12-21"]);
    const cooling = (averageTempC: number | null, coolingDegreeDays: number, dates = ["2026-12-21"]) =>
      withFreshWeather({ ...old, ...geodata(dates), climate: { ...old.climate, averageTempC, coolingDegreeDays } }, now).climate
        .coolingDegreeDays;
    expect(cooling(12, 216)).toBe(0);
    expect(cooling(24.5, 441)).toBe(6.5);
    expect(cooling(null, 216)).toBeNull();
    // Another day's figure isn't today's.
    expect(cooling(12, 216, ["2026-12-18"])).toBeNull();
  });

  it("drops a forecast from days ago, so the phone asks for a fresh one", () => {
    const data = geodata(["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]);
    const fresh = withFreshWeather(data, now);
    expect(fresh.weatherForecast).toEqual([]);
    expect(fresh.climate.currentTempC).toBeNull();
    expect(fresh.climate.airQualityIndex).toBe(12);
    expect(needsDeviceWeather(fresh)).toBe(true);
  });

  it("drops weather alerts that have already ended", () => {
    const data = geodata(["2026-12-21"], ["2026-12-21T08:00:00Z", "2026-12-23T08:00:00Z"]);
    const fresh = withFreshWeather(data, now);
    expect(fresh.weatherAlerts?.alerts).toHaveLength(1);
    expect(fresh.weatherAlerts?.totalAlerts).toBe(1);
    expect(fresh.weatherAlerts?.alerts[0].ends).toBe("2026-12-23T08:00:00Z");
  });
});
