import { alertBadge, nearbyDisasters } from "@/lib/disaster-alerts";
import { buildFallbackAssessment, describeWeatherAlerts } from "@/lib/geosight-assistant";
import { buildResilienceScore } from "@/lib/resilience-score";
import { buildHazardResilienceSummary } from "@/lib/scoring";
import type { AnalyzeRequestBody, GdacsAlertSummary, GdacsAlertSummaryItem, GeodataResult } from "@/types";

function item(eventId: number, alertLevel: string, distanceKm: number | null): GdacsAlertSummaryItem {
  return {
    eventId,
    episodeId: 1,
    eventType: "TC",
    eventLabel: "Tropical cyclone",
    alertLevel,
    alertScore: null,
    country: "Philippines",
    description: "Cyclone",
    distanceKm,
    fromDate: null,
    toDate: null,
    datemodified: null,
    reportUrl: null,
  };
}

function feed(alerts: GdacsAlertSummaryItem[]): GdacsAlertSummary {
  const red = alerts.filter((alert) => alert.alertLevel === "Red").length;
  return {
    totalCurrentAlerts: alerts.length,
    elevatedCurrentAlerts: red,
    redCurrentAlerts: red,
    orangeCurrentAlerts: 0,
    nearestAlert: alerts[0] ?? null,
    featuredAlerts: alerts.slice(0, 3),
  };
}

const farCyclone = feed([item(1, "Red", 10_700)]);

describe("far-away disasters", () => {
  it("are not counted as near the spot", () => {
    expect(nearbyDisasters(farCyclone)).toEqual([]);
    expect(nearbyDisasters(feed([item(1, "Red", null)]))).toEqual([]);
    expect(nearbyDisasters(feed([item(1, "Green", 90), item(2, "Red", 300)])).map((a) => a.eventId)).toEqual([2, 1]);
  });

  it("don't turn the badge red", () => {
    expect(alertBadge({ state: "none" }, farCyclone)).toEqual({
      text: "No disaster alerts within 500 km",
      tone: "neutral",
    });
    expect(alertBadge({ state: "none" }, feed([item(1, "Red", 200)])).tone).toBe("red");
  });

  it("don't lower the resilience score or fill the chat answer", () => {
    const geodata = {
      climate: { airQualityIndex: 20 },
      hazards: { earthquakeCount30d: 0, activeFireCount7d: 0, nearestFireKm: null },
      hazardAlerts: farCyclone,
      weatherAlerts: { totalAlerts: 0, extremeOrSevere: 0, alerts: [] },
      weatherForecast: [],
      landClassification: [],
      sources: { epaHazards: { status: "limited" } },
    } as unknown as GeodataResult;
    const domain = buildResilienceScore(geodata)?.domains.find((entry) => entry.key === "alerts");
    expect(domain?.status).toBe("good");
    const ask = (data: GeodataResult) =>
      buildFallbackAssessment({
        profileId: "hiking",
        question: "What are the hazards and risks here?",
        locationName: "Kent, WA",
        location: { lat: 47.38, lng: -122.23 },
        geodata: data,
      } as AnalyzeRequestBody);
    expect(ask(geodata)).not.toContain("meaningful loaded hazard signals here");
    expect(ask({ ...geodata, hazardAlerts: feed([item(1, "Red", 200)]) })).toContain(
      "meaningful loaded hazard signals here",
    );
  });
});

describe("the disaster part of the hazard score", () => {
  const domain = (alerts: GdacsAlertSummaryItem[]) => {
    const geodata = {
      climate: { airQualityIndex: null, currentTempC: null, weatherRiskSummary: null, windSpeedKph: null },
      hazards: { activeFireCount7d: null, nearestFireKm: null, earthquakeCount30d: null, strongestEarthquakeMagnitude30d: null, nearestEarthquakeKm: null },
      seismicDesign: null,
      epaHazards: null,
      airQuality: null,
      floodZone: null,
      hazardAlerts: feed(alerts),
      sources: { floodZone: { status: "unavailable" }, climate: {}, epaHazards: {} },
    } as unknown as GeodataResult;
    return buildHazardResilienceSummary(geodata).domains.find((entry) => entry.domain === "alerts");
  };
  const score = (alerts: GdacsAlertSummaryItem[]) => domain(alerts)?.score;

  it("counts only disasters near the spot", () => {
    expect(score([])).toBe(85);
    expect(score([item(1, "Red", 9000)])).toBe(85);
    expect(score([item(1, "Green", 200)])).toBe(65);
    expect(score([item(1, "Green", 200), item(2, "Red", 300)])).toBe(25);
  });

  it("counts one as one", () => {
    expect(domain([item(1, "Green", 200)])?.detail).toBe("1 GDACS disaster alert within 500 km");
    expect(domain([item(1, "Green", 200), item(2, "Red", 300)])?.detail).toMatch(/^2 GDACS disaster alerts/);
  });
});

describe("local warnings", () => {
  const warning = {
    id: "w",
    event: "Tornado Warning",
    severity: "Extreme",
    urgency: "Immediate",
    areaDesc: "",
    headline: null,
    effective: null,
    expires: null,
    url: null,
  };

  it("show even when the worldwide feed is down", () => {
    expect(alertBadge({ state: "active", alerts: [warning] }, null)).toEqual({ text: "Tornado Warning", tone: "red" });
  });

  it("are never reported as clear when the check failed", () => {
    expect(alertBadge({ state: "unchecked" }, farCyclone).text).toMatch(/Couldn't check/);
    const line = describeWeatherAlerts({
      weatherAlerts: null,
      sources: { weatherAlerts: { status: "limited" } },
    } as unknown as GeodataResult);
    expect(line).toMatch(/could not be checked/);
  });
});
