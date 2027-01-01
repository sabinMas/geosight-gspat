import { analyzeGeneralExplore } from "@/lib/analysis/generalExplore";
import type { LensGeometryContext } from "@/lib/analysis/shared";
import { fetchClimateSnapshot } from "@/lib/open-meteo";
import type { WeatherForecastDay } from "@/types";

jest.mock("@/lib/open-meteo");
// Jest can't read one of Turf's dependencies, and no geometry matters here.
jest.mock("@turf/turf", () => ({ point: () => ({}), destination: () => ({ geometry: { coordinates: [0, 0] } }) }));
jest.mock("@/lib/nearby-search", () => ({ fetchNearbyPlaces: async () => [] }));
jest.mock("@/lib/nearby-infrastructure", () => {
  const actual = jest.requireActual("@/lib/nearby-infrastructure");
  return { ...actual, fetchNearbyInfrastructure: async () => actual.NO_INFRASTRUCTURE };
});
jest.mock("@/lib/usgs", () => ({ fetchElevations: async () => [] }));

const spot = { centroid: { lat: 47, lng: -121 }, sampleRadiusKm: 2, geometryLabel: "Place" } as LensGeometryContext;

const day = (dayLabel: string, conditionLabel: string): WeatherForecastDay => ({
  date: "2027-01-01", dayLabel, conditionLabel, weatherCode: null, highTempC: 2, lowTempC: -3, precipitationMm: null,
  precipitationProbability: null, windSpeedKph: 10, uvIndex: null, sunrise: null, sunset: null,
});

/** The National Weather Service stand-in, which never fills in the short summary. */
const forecast = (...labels: string[]) => {
  jest.mocked(fetchClimateSnapshot).mockResolvedValue({
    provider: "National Weather Service",
    climate: {
      currentTempC: 1, averageTempC: 0, dailyHighTempC: 2, dailyLowTempC: -3, coolingDegreeDays: null,
      precipitationMm: null, windSpeedKph: 10, airQualityIndex: null, weatherRiskSummary: null,
    },
    forecast: labels.map((label, index) => day(["Fri", "Sat", "Sun"][index], label)),
  });
};

const weather = async () => {
  const result = await analyzeGeneralExplore(spot, "Stampede Pass");
  return { text: result.fallbackNarrative, row: result.metrics.find((row) => row.id === "general-weather")! };
};

describe("the weather in a place overview", () => {
  it("names a blizzard the backup forecast has for the third day", async () => {
    forecast("Mostly Cloudy", "Cloudy", "Blizzard");
    const { text, row } = await weather();
    expect(text).toContain("In the next 3 days: Sun: Blizzard.");
    expect(row).toMatchObject({ value: "Sun: Blizzard", riskLevel: "high" });
    expect(text + row.value).not.toMatch(/no (rain|storms)/i);
  });

  it("says no storms only after looking, and never says no rain", async () => {
    forecast("Light Rain", "Cloudy", "Sunny");
    const calm = await weather();
    expect(calm.row.value).toBe("No storms in the forecast");
    expect(calm.text).not.toMatch(/no rain/i);
    expect(calm.text).toContain("Official weather alerts weren't checked here.");

    forecast();
    const unknown = await weather();
    expect(unknown.row.value).toBe("Couldn't check the forecast");
    expect(unknown.text).not.toMatch(/no storms/i);
  });
});
