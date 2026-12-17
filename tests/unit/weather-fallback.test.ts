import { mergeDeviceWeather, needsDeviceWeather } from "@/lib/weather-fallback";
import { GeodataResult } from "@/types";

function geodata(overrides: Partial<GeodataResult> = {}): GeodataResult {
  return {
    climate: {
      currentTempC: null,
      averageTempC: null,
      dailyHighTempC: null,
      dailyLowTempC: null,
      coolingDegreeDays: null,
      precipitationMm: null,
      windSpeedKph: null,
      airQualityIndex: 21,
      weatherRiskSummary: null,
    },
    weatherForecast: [],
    sources: {
      climate: {
        id: "climate",
        label: "Weather and air quality",
        provider: "Open-Meteo",
        status: "limited",
        lastUpdated: null,
        freshness: "Cached up to 6 hours",
        coverage: "Global",
        confidence: "",
      },
    },
    ...overrides,
  } as unknown as GeodataResult;
}

const snapshot = {
  climate: {
    currentTempC: -1.3,
    averageTempC: -2.1,
    dailyHighTempC: -0.4,
    dailyLowTempC: -3.7,
    coolingDegreeDays: 0,
    precipitationMm: 11.4,
    windSpeedKph: 13.1,
    airQualityIndex: null,
    weatherRiskSummary: "Snowfall conditions expected",
  },
  forecast: [
    {
      date: "2026-12-17",
      dayLabel: "Thu",
      conditionLabel: "Snow",
      weatherCode: 75,
      highTempC: -0.4,
      lowTempC: -3.7,
      precipitationMm: 11.4,
      precipitationProbability: 94,
      windSpeedKph: 25,
      uvIndex: 1,
    },
  ],
} as Parameters<typeof mergeDeviceWeather>[1];

describe("device weather fallback", () => {
  it("asks for weather only when the server sent none", () => {
    expect(needsDeviceWeather(null)).toBe(false);
    expect(needsDeviceWeather(geodata())).toBe(true);
    expect(needsDeviceWeather(geodata({ weatherForecast: snapshot.forecast }))).toBe(false);
  });

  it("folds the device forecast in and keeps the server's air quality", () => {
    const merged = mergeDeviceWeather(geodata(), snapshot);
    expect(merged.weatherForecast).toHaveLength(1);
    expect(merged.climate.currentTempC).toBe(-1.3);
    expect(merged.climate.airQualityIndex).toBe(21);
    expect(merged.sources.climate.status).toBe("live");
    expect(needsDeviceWeather(merged)).toBe(false);
  });

  it("leaves the brief alone when the device got nothing either", () => {
    const empty = { ...snapshot, forecast: [], climate: { ...snapshot.climate, currentTempC: null } };
    const original = geodata();
    expect(mergeDeviceWeather(original, empty)).toBe(original);
  });
});
