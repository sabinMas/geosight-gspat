import { buildLocationTrends, describeIndustrialSites } from "@/lib/data-trends";
import { buildGroqAnalysisContextBlock } from "@/lib/geosight-assistant";
import type { AnalyzeRequestBody, GeodataResult } from "@/types";

const hazards = (overrides: object) => ({
  superfundCount: 0, triCount: 0, nearestSuperfundName: null, nearestSuperfundDistanceKm: null, ...overrides,
});

describe("industrial sites", () => {
  it("doesn't call European industrial sites Superfund", () => {
    const { value, detail } = describeIndustrialSites(
      hazards({ superfundCount: 3, nearestSuperfundName: "Werk Nord", nearestSuperfundDistanceKm: 4.2, source: "eea" }),
      "metric",
    );
    expect(value).toBe("3 industrial sites");
    expect(detail).toContain("Nearest registered industrial site Werk Nord at 4.2 km.");
    expect(`${value} ${detail}`).not.toMatch(/Superfund|TRI/);
  });

  it("doesn't say none when there are TRI facilities", () => {
    expect(describeIndustrialSites(hazards({ triCount: 12 }), "us")).toEqual({
      value: "0 Superfund / 12 TRI",
      detail: "No Superfund site within roughly 31 mi, but 12 facilities that report toxic releases (TRI).",
    });
    expect(describeIndustrialSites(hazards({}), "us").detail).toBe("No Superfund or TRI site was returned within roughly 31 mi.");
  });
});

/** A brief where every part not under test is empty. */
function brief(overrides: object): GeodataResult {
  const source = new Proxy({}, { get: () => ({ provider: "Test provider", status: "live" }) });
  const nothing = { distanceKm: null, name: "" };
  return {
    coordinates: { lat: 52.5, lng: 13.4 }, elevationMeters: 34, nearestWaterBody: nothing, nearestRoad: nothing, nearestPower: nothing,
    climate: { currentTempC: 3, averageTempC: 2, airQualityIndex: null, windSpeedKph: 5, coolingDegreeDays: null, dailyHighTempC: null, dailyLowTempC: null, precipitationMm: null, weatherRiskSummary: null },
    hazards: { activeFireCount7d: null, nearestFireKm: null, earthquakeCount30d: null, strongestEarthquakeMagnitude30d: null, nearestEarthquakeKm: null },
    demographics: { countyName: null, population: null, medianHouseholdIncome: null, medianHomeValue: null, geographicGranularity: "country" },
    amenities: { schoolCount: null, healthcareCount: null, transitStopCount: null, parkCount: null, commercialCount: null, foodAndDrinkCount: null, trailheadCount: null },
    groundwater: { wells: [], nearestWell: null, wellCount: 0 },
    broadband: null, floodZone: null, streamGauges: [], soilProfile: null, seismicDesign: null, climateHistory: null, solarResource: null,
    airQuality: null, epaHazards: null, hazardAlerts: null, weatherAlerts: null, weatherForecast: [], landClassification: [],
    sourceNotes: [], sources: source, ...overrides,
  } as unknown as GeodataResult;
}

describe("income", () => {
  const income = (provider: string, granularity: string) =>
    buildLocationTrends(
      brief({
        demographics: {
          countyName: "Berlin", population: 3_700_000, medianHouseholdIncome: 26_000, medianHomeValue: null,
          geographicGranularity: granularity, incomeDefinition: "Eurostat median equivalised net income", incomeReferenceYear: 2024,
        },
        sources: new Proxy({}, { get: () => ({ provider, status: "live" }) }),
      }),
    );

  it("shows Eurostat figures in euros and names what they are", () => {
    const trends = income("Eurostat", "nuts2_region");
    const item = trends.find((trend) => trend.id === "trend-income");
    expect(item?.value).toBe("€26,000");
    expect(item?.detail).toContain("Eurostat median equivalised net income (2024)");
    expect(JSON.stringify(trends)).not.toContain("ACS 5-year Census");
  });

  it("keeps dollars for US counties", () => {
    expect(income("FCC + US Census ACS 5-year", "county").find((trend) => trend.id === "trend-income")?.value).toBe("$26,000");
  });
});

describe("what the assistant is told about its sources", () => {
  const facts = buildGroqAnalysisContextBlock({
    profileId: "hiking", question: "How high is this?", locationName: "Here", location: { lat: 47, lng: -121 },
    geodata: brief({
      landClassification: [{ label: "Vegetation", value: 80, confidence: 0.9, color: "#0a0" }],
      weatherForecast: [{ date: "2027-01-01", dayLabel: "Fri", conditionLabel: "Snow", highTempC: 0, lowTempC: -4, precipitationProbability: 80 }],
      sources: new Proxy({}, {
        get: (_target, key) => ({
          provider: key === "elevation" ? "USGS National Map EPQS" : key === "climate" ? "National Weather Service (backup)" : "Test provider",
          status: "live",
        }),
      }),
    }),
  } as unknown as AnalyzeRequestBody);

  it("names who really supplied elevation, weather and land cover", () => {
    expect(facts).toContain("(USGS National Map EPQS, direct live)");
    expect(facts).toContain("Current weather snapshot (National Weather Service (backup), direct live)");
    expect(facts).toContain("7-day weather forecast (National Weather Service (backup), direct live)");
    expect(facts).toContain("mapped on OpenStreetMap, not a satellite reading");
    expect(facts).not.toMatch(/Mapbox|ML classification/);
  });

  it("calls missing fire data unknown, not zero", () => {
    expect(facts).toMatch(/unknown whether fires are burning nearby|whether there are fires nearby is unknown/);
    expect(facts).not.toContain("defaults to 0");
  });
});
