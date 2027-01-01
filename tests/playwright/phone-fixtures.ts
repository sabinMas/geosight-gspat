import type { Page } from "@playwright/test";

/** A finished brief, so phone tests don't depend on outside data. */
export function briefFixture(lat: number, lng: number) {
  const source = (label: string) => ({
    id: label,
    label,
    provider: "Test",
    status: "live",
    lastUpdated: new Date().toISOString(),
    freshness: "Live",
    coverage: "US",
    confidence: "High",
  });
  const checkedAt = new Date().toISOString();
  return {
    coordinates: { lat, lng },
    elevationMeters: 1889,
    nearestWaterBody: { name: "Test Creek", distanceKm: 1.2 },
    nearestRoad: { name: "Test Road", distanceKm: 0.4 },
    nearestPower: { name: "Test Line", distanceKm: 9 },
    climate: {
      currentTempC: 4,
      averageTempC: 3,
      dailyHighTempC: 7,
      dailyLowTempC: -1,
      coolingDegreeDays: 0,
      precipitationMm: 2,
      windSpeedKph: 11,
      airQualityIndex: 20,
      weatherRiskSummary: null,
    },
    hazards: {
      earthquakeCount30d: 0,
      strongestEarthquakeMagnitude30d: null,
      nearestEarthquakeKm: null,
      activeFireCount7d: 0,
      nearestFireKm: null,
    },
    demographics: {
      countyName: "Test County",
      stateCode: "WA",
      population: 40000,
      medianHouseholdIncome: 60000,
      medianHomeValue: 400000,
      geographicGranularity: "county",
      populationReferenceYear: 2024,
      incomeReferenceYear: 2024,
      incomeDefinition: "Median household income",
    },
    amenities: {
      schoolCount: 0,
      healthcareCount: 0,
      foodAndDrinkCount: 0,
      transitStopCount: 0,
      parkCount: 1,
      trailheadCount: 2,
      commercialCount: 0,
    },
    broadband: null,
    floodZone: null,
    streamGauges: [],
    groundwater: { wells: [], wellCount: 0, nearestWell: null },
    soilProfile: null,
    seismicDesign: null,
    climateHistory: null,
    solarResource: null,
    airQuality: null,
    epaHazards: null,
    hazardAlerts: null,
    weatherAlerts: { alerts: [] },
    weatherForecast: [],
    landClassification: [{ label: "Vegetation", value: 100, confidence: 0.9, color: "#00aa00" }],
    soilProfileExtended: null,
    // These three are filled in so the phone doesn't go and look them up itself.
    terrainDerivatives: {
      slopeDegrees: 12,
      aspectDegrees: 200,
      terrainRuggednessIndex: 5,
      relativeReliefM: 30,
      source: "usgs_3dep_lidar",
      resolutionM: 1,
      surveyYear: 2021,
    },
    fieldAccess: {
      nearestRoad: { name: "Test Road", kind: "track", distanceKm: 0.4 },
      nearestTrail: { name: "Test Trail", kind: "path", distanceKm: 0.2 },
      nearestWater: { name: "Test Creek", kind: "stream", distanceKm: 1.2 },
      trailheadCount: 2,
      searchRadiusM: 3000,
      trailheadRadiusM: 16000,
      checkedAt,
    },
    landStatus: { units: [], source: "USGS PAD-US", checkedAt },
    sources: Object.fromEntries(
      [
        "elevation",
        "infrastructure",
        "climate",
        "hazards",
        "hazardFire",
        "demographics",
        "amenities",
        "landClassification",
        "broadband",
        "floodZone",
        "water",
        "groundwater",
        "soilProfile",
        "seismicDesign",
        "climateHistory",
        "solarResource",
        "airQuality",
        "epaHazards",
        "hazardAlerts",
        "weatherAlerts",
      ].map((key) => [key, source(key)]),
    ),
    sourceNotes: [],
  };
}

/** Answer every brief request with the fixture, for whatever spot was asked. */
export async function answerBriefs(page: Page) {
  await page.route("**/api/geodata?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: briefFixture(Number(params.get("lat")), Number(params.get("lng"))) });
  });
}
