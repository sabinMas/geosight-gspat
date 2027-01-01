import { buildOutdoorFit } from "@/lib/outdoor-fit";
import { wmoCodeToConditionLabel, wmoCodeToRiskLabel } from "@/lib/open-meteo";
import { checkWeatherAlerts, describeWeatherRisk, weatherConcerns } from "@/lib/weather-watch";
import type { GeodataResult, WeatherForecastDay } from "@/types";

const NOW = new Date("2027-01-01T20:00:00Z");

function day(overrides: Partial<WeatherForecastDay> = {}): WeatherForecastDay {
  return {
    date: "2027-01-01",
    dayLabel: "Fri",
    conditionLabel: "Partly cloudy",
    weatherCode: 2,
    highTempC: 8,
    lowTempC: 1,
    precipitationMm: 0,
    precipitationProbability: 5,
    windSpeedKph: 12,
    uvIndex: 1,
    sunrise: null,
    sunset: null,
    ...overrides,
  };
}

const warning = {
  id: "a1",
  event: "Flood Warning",
  severity: "Severe",
  urgency: "Immediate",
  areaDesc: "King, WA",
  headline: "Flood Warning issued January 1 at 9:12AM PST until January 2 at 4:00PM PST",
  effective: null,
  expires: "2027-01-03T00:00:00Z",
  url: null,
};

/** A lowland US spot with everything going for it: water, trailhead, flat ground, clean air. */
function spot(overrides: Record<string, unknown> = {}): GeodataResult {
  return {
    elevationMeters: 40,
    climate: { currentTempC: 6, windSpeedKph: 8, airQualityIndex: 20, weatherRiskSummary: null },
    weatherForecast: [day(), day({ dayLabel: "Sat" }), day({ dayLabel: "Sun" })],
    weatherAlerts: { totalAlerts: 0, extremeOrSevere: 0, alerts: [] },
    terrainDerivatives: { slopeDegrees: 2 },
    hazards: { activeFireCount7d: 0, activeFireRadiusKm: 50, nearestFireKm: null },
    amenities: { trailheadCount: 2 },
    nearestWaterBody: { name: "Green River", distanceKm: 0.4 },
    floodZone: null,
    sources: { weatherAlerts: { status: "live", lastUpdated: NOW.toISOString() } },
    ...overrides,
  } as unknown as GeodataResult;
}

const failedAlerts = { weatherAlerts: null, sources: { weatherAlerts: { status: "limited" } } };
const abroad = { weatherAlerts: null, sources: { weatherAlerts: { status: "unavailable" } } };
const withWarning = { weatherAlerts: { totalAlerts: 1, extremeOrSevere: 1, alerts: [warning] } };

describe("checkWeatherAlerts", () => {
  it("tells none, failed, not covered and active apart", () => {
    expect(checkWeatherAlerts(spot(), NOW).state).toBe("none");
    expect(checkWeatherAlerts(spot(failedAlerts), NOW).state).toBe("unchecked");
    expect(checkWeatherAlerts(spot(abroad), NOW).state).toBe("outside");
    expect(checkWeatherAlerts(spot(withWarning), NOW).state).toBe("active");
  });

  it("does not trust an old all-clear", () => {
    const later = new Date(NOW.getTime() + 3 * 60 * 60 * 1000);
    expect(checkWeatherAlerts(spot(), later).state).toBe("unchecked");
  });
});

describe("describeWeatherRisk", () => {
  it("leads with an active warning", () => {
    const risk = describeWeatherRisk(spot(withWarning), NOW);
    expect(risk.value).toBe("Flood Warning");
    expect(risk.detail).toContain("until January 2");
  });

  it.each([
    ["not loaded", null],
    ["alerts failed", spot(failedAlerts)],
    ["weather failed", spot({ weatherForecast: [], climate: { currentTempC: null, windSpeedKph: null } })],
  ])("never reads as an all-clear when %s", (_name, geodata) => {
    const { value } = describeWeatherRisk(geodata, NOW);
    expect(value).toMatch(/couldn't check|not loaded/i);
  });

  it("reads heavy snow in the National Weather Service backup forecast", () => {
    const geodata = spot({ weatherForecast: [day({ conditionLabel: "Heavy Snow", weatherCode: null })] });
    expect(describeWeatherRisk(geodata, NOW).value).toBe("Today: Heavy Snow");
  });

  it.each([
    ["days of heavy rain", { conditionLabel: "Rain", weatherCode: 65, precipitationMm: 70 }, "Today: Heavy rain, about 70 mm (2.8 in)"],
    ["a wet day whose label says little", { conditionLabel: "Rain", weatherCode: 63, precipitationMm: 30 }, "Today: Heavy rain, about 30 mm (1.2 in)"],
    ["violent showers", { conditionLabel: "Rain showers", weatherCode: 82, precipitationMm: 12 }, "Today: Heavy rain"],
  ])("counts %s", (_name, overrides, expected) => {
    const geodata = spot({ weatherForecast: [day(overrides)] });
    expect(weatherConcerns(geodata)).toEqual([expected]);
    expect(describeWeatherRisk(geodata, NOW).value).toBe(expected);
    expect(buildOutdoorFit(geodata, NOW).verdict).not.toMatch(/looks good/i);
  });

  it("doesn't call an ordinary wet day heavy rain", () => {
    expect(weatherConcerns(spot({ weatherForecast: [day({ conditionLabel: "Rain", weatherCode: 61, precipitationMm: 8 })] }))).toEqual([]);
  });

  it("counts extreme cold, heat and wind", () => {
    expect(weatherConcerns(spot({ weatherForecast: [day({ lowTempC: -25 })] }))?.[0]).toMatch(/Very cold, down to -25°C \(-13°F\)/);
    expect(weatherConcerns(spot({ weatherForecast: [day({ highTempC: 41 })] }))?.[0]).toMatch(/Very hot/);
    expect(weatherConcerns(spot({ weatherForecast: [day({ windSpeedKph: 70 })] }))?.[0]).toMatch(/Strong wind/);
    expect(weatherConcerns(spot())).toEqual([]);
  });
});

describe("buildOutdoorFit", () => {
  it("says it looks good only when the weather and alerts were checked too", () => {
    expect(buildOutdoorFit(spot(), NOW).verdict).toBe("Looks good for outdoor use");
  });

  it.each([
    ["a flood warning", withWarning, /^Flood Warning/],
    ["alerts that failed", failedAlerts, /alerts couldn't be checked/],
    ["no forecast", { weatherForecast: [] }, /forecast couldn't be checked/],
    ["a blizzard", { weatherForecast: [day({ conditionLabel: "Snow", lowTempC: -24, windSpeedKph: 70 })] }, /check/],
    ["a spot outside the US", abroad, /Reasonable/],
  ])("does not say it looks good with %s", (_name, overrides, expected) => {
    const { verdict } = buildOutdoorFit(spot(overrides), NOW);
    expect(verdict).not.toMatch(/looks good/i);
    expect(verdict).toMatch(expected);
  });

  it("goes by slope, not elevation, for how easy the ground is", () => {
    const bluff = buildOutdoorFit(spot({ terrainDerivatives: { slopeDegrees: 40 } }), NOW);
    expect(JSON.stringify(bluff.signals)).not.toMatch(/gentle|easy/i);
    expect(bluff.signals.find((signal) => signal.label === "Slope")?.verdict).toBe("Very steep ground");
  });

  it("names what it couldn't check", () => {
    const fit = buildOutdoorFit(
      spot({ terrainDerivatives: null, hazards: { activeFireCount7d: null, nearestFireKm: null } }),
      NOW,
    );
    expect(fit.unchecked).toEqual(["how steep it is", "fires nearby"]);
  });
});

describe("weather codes", () => {
  it("calls snow showers snow, and freezing rain freezing", () => {
    expect(wmoCodeToRiskLabel(85)).toBe("Snow showers");
    expect(wmoCodeToRiskLabel(86)).toBe("Snow showers");
    expect(wmoCodeToRiskLabel(82)).toBe("Heavy showers");
    expect(wmoCodeToRiskLabel(67)).toBe("Freezing rain");
    expect(wmoCodeToConditionLabel(56)).toBe("Freezing drizzle");
    expect(wmoCodeToConditionLabel(63)).toBe("Rain");
  });
});
