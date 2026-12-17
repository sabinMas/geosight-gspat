import {
  buildFallbackAssessment,
  buildGroqAnalysisContextBlock,
  describeWeatherAlerts,
  inferResponseMode,
  LIVE_DATA_LOADING_NOTE,
} from "@/lib/geosight-assistant";
import type { AnalyzeRequestBody, GeodataResult } from "@/types";

const stormAlert = {
  id: "a1",
  event: "Winter Storm Warning",
  severity: "Severe",
  urgency: "Expected",
  areaDesc: "West Slopes of the Central Cascades",
  headline: "Winter Storm Warning issued for the Cascades",
  effective: "2026-12-17T10:00:00-08:00",
  expires: "2026-12-18T16:00:00-08:00",
  url: null,
};

function geodataWith(overrides: Partial<GeodataResult>): GeodataResult {
  return {
    elevationMeters: 1650,
    climate: { currentTempC: -3, windSpeedKph: 30, airQualityIndex: 12 },
    hazards: {},
    weatherForecast: [],
    landClassification: [],
    sources: {},
    ...overrides,
  } as unknown as GeodataResult;
}

function payload(geodata?: GeodataResult): AnalyzeRequestBody {
  return {
    profileId: "hiking",
    question: "Is it safe to hike here today?",
    locationName: "Paradise, Mount Rainier",
    location: { lat: 46.7867, lng: -121.7353 },
    geodata,
  };
}

describe("assistant grounding in live conditions", () => {
  it("names each active NWS alert with its end time", () => {
    const line = describeWeatherAlerts(
      geodataWith({ weatherAlerts: { totalAlerts: 1, extremeOrSevere: 1, alerts: [stormAlert] } }),
    );
    expect(line).toContain("ACTIVE WEATHER ALERTS");
    expect(line).toContain("Winter Storm Warning");
    expect(line).toContain("until 2026-12-18T16:00:00-08:00");
  });

  it("says plainly when no alerts are in effect", () => {
    const line = describeWeatherAlerts(
      geodataWith({ weatherAlerts: { totalAlerts: 0, extremeOrSevere: 0, alerts: [] } }),
    );
    expect(line).toContain("none in effect");
  });

  it("puts the alert at the top of the live context block", () => {
    const block = buildGroqAnalysisContextBlock(
      payload(geodataWith({ weatherAlerts: { totalAlerts: 1, extremeOrSevere: 1, alerts: [stormAlert] } })),
    );
    const liveSection = block.split("Live location context:")[1];
    expect(liveSection.trim().startsWith("- ACTIVE WEATHER ALERTS")).toBe(true);
    expect(block).not.toContain("School context");
  });

  it("tells the model when live data hasn't loaded yet", () => {
    const block = buildGroqAnalysisContextBlock(payload(undefined));
    expect(block).toContain(LIVE_DATA_LOADING_NOTE);
  });

  it("opens the built-in answer with an active alert", () => {
    const answer = buildFallbackAssessment(
      payload(geodataWith({ weatherAlerts: { totalAlerts: 2, extremeOrSevere: 1, alerts: [stormAlert] } })),
    );
    expect(answer.startsWith("Heads up: the National Weather Service has a Winter Storm Warning in effect here")).toBe(true);
    expect(answer).toContain("(2 alerts in effect)");
  });
});

describe("response mode", () => {
  it("treats a safety question about hiking as analysis, not a place search", () => {
    expect(inferResponseMode("Is it safe to hike here today?")).toBe("analysis");
    expect(inferResponseMode("Any trailheads near here?")).toBe("nearby_places");
    expect(inferResponseMode("Where can I get coffee nearby?")).toBe("nearby_places");
  });
});

describe("answer style", () => {
  it("ends the context block with a short-answer reminder", () => {
    const block = buildGroqAnalysisContextBlock(payload(undefined));
    expect(block.trim().endsWith("go longer only when asked for detail.")).toBe(true);
  });
});

describe("slope in the AI context", () => {
  it("states slope, aspect and the 3DEP source", () => {
    const block = buildGroqAnalysisContextBlock(
      payload(
        geodataWith({
          terrainDerivatives: {
            slopeDegrees: 23.4,
            aspectDegrees: 182,
            terrainRuggednessIndex: 4,
            relativeReliefM: 9,
            source: "usgs_3dep_10m",
            resolutionM: 10,
            sampleSpacingM: 10,
          },
        }),
      ),
    );
    expect(block).toContain("Slope at this spot (USGS 3DEP bare-earth 10 m, derived live): about 23 degrees, facing south");
  });
});

describe("weather alert end time", () => {
  it("uses when the hazard ends, not when the NWS message expires", () => {
    const alert = {
      ...stormAlert,
      expires: "2026-12-17T17:45:00-08:00",
      ends: "2026-12-20T16:00:00-08:00",
    };
    const geodata = geodataWith({
      weatherAlerts: { totalAlerts: 1, extremeOrSevere: 1, alerts: [alert] },
    } as Partial<GeodataResult>);
    const line = describeWeatherAlerts(geodata);
    expect(line).toContain("until 2026-12-20T16:00:00-08:00");
    expect(line).not.toContain("17:45");
    const fallback = buildFallbackAssessment(payload(geodata));
    expect(fallback).toContain("until 2026-12-20T16:00:00-08:00");
  });
});
