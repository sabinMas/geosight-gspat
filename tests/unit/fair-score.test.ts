import { buildAnalysisOverview } from "@/lib/analysis-summary";
import { getProfileById } from "@/lib/profiles";
import { calculateProfileScore, describeScoreBasis, describeSlope, scoreSlopeInterest } from "@/lib/scoring";
import type { GeodataResult } from "@/types";

const source = (status: string) => ({ id: "s", label: "s", provider: "p", status, lastUpdated: null, freshness: "", coverage: "", confidence: "" });

interface Spot {
  elevation?: number | null;
  slope?: number | null;
  water?: number | null;
  road?: number | null;
  trailheads?: number | null;
  tempC?: number | null;
  rainMm?: number | null;
  aqi?: number | null;
  /** OpenStreetMap answered. */
  map?: boolean;
  cover?: Record<string, number>;
}

function spot({ elevation = 300, slope = 10, water = 1, road = 1, trailheads = 2, tempC = 15, rainMm = 0, aqi = 30, map = true, cover = {} }: Spot) {
  const count = map ? 1 : null;
  return {
    coordinates: { lat: 47, lng: -121 },
    elevationMeters: elevation,
    nearestWaterBody: { name: "Creek", distanceKm: water },
    nearestRoad: { name: "Road", distanceKm: road },
    nearestPower: { name: "Line", distanceKm: 5 },
    climate: {
      currentTempC: tempC, averageTempC: tempC, dailyHighTempC: null, dailyLowTempC: null, coolingDegreeDays: null,
      precipitationMm: rainMm, windSpeedKph: null, airQualityIndex: aqi, weatherRiskSummary: null,
    },
    amenities: {
      schoolCount: count, healthcareCount: count, foodAndDrinkCount: count, transitStopCount: count, parkCount: count,
      commercialCount: count, trailheadCount: map ? trailheads : null,
    },
    landClassification: Object.entries(cover).map(([label, value]) => ({ label, value, confidence: 0.9, color: "#000" })),
    terrainDerivatives: slope === null ? null : { slopeDegrees: slope, aspectDegrees: 0, terrainRuggednessIndex: 2, relativeReliefM: 4 },
    airQuality: null, broadband: null, floodZone: null, streamGauges: [], hazardAlerts: null, epaHazards: null, seismicDesign: null,
    sources: { broadband: source("limited"), floodZone: source("limited"), epaHazards: source("limited") },
  } as unknown as GeodataResult;
}

const total = (profileId: string, geodata: GeodataResult) => calculateProfileScore(geodata, getProfileById(profileId)).total;

const mountainForest = spot({ elevation: 1_600, slope: 22, cover: { Vegetation: 95, Water: 5 } });
const industrialLowland = spot({ elevation: 10, slope: 1, cover: { Urban: 60, "Barren/Industrial": 40 } });
const nothing = spot({ elevation: null, slope: null, water: null, road: null, tempC: null, rainMm: null, aqi: null, map: false });

describe("the score favors natural land outdoors", () => {
  it.each(["field-research", "hiking"])("puts mountain forest well above an industrial lowland for %s", (profileId) => {
    expect(total(profileId, mountainForest)! - total(profileId, industrialLowland)!).toBeGreaterThanOrEqual(20);
  });

  it("doesn't mark steep ground down for interest, but never calls it easy", () => {
    expect(scoreSlopeInterest(25)!).toBeGreaterThan(scoreSlopeInterest(1)!);
    expect(scoreSlopeInterest(45)!).toBeLessThan(scoreSlopeInterest(25)!);
    expect(describeSlope(2)).toContain("easy");
    for (const slope of [16, 25, 33, 50]) expect(describeSlope(slope)).not.toContain("easy");
    expect(total("hiking", spot({ slope: 25 }))!).toBeGreaterThan(total("hiking", spot({ slope: 1 }))!);
  });

  it("doesn't mark high mountains down for being high", () => {
    expect(total("hiking", spot({ elevation: 2_400 }))).toBe(total("hiking", spot({ elevation: 400 })));
  });
});

describe("the score leaves out what it doesn't know", () => {
  it("gives no number when every source is down", () => {
    for (const profileId of ["field-research", "hiking", "emergency-response", "energy-solar"]) {
      const score = calculateProfileScore({ ...nothing, nearestPower: { name: "", distanceKm: null } }, getProfileById(profileId));
      expect(score.total).toBeNull();
      expect(score.checksKnown).toBe(0);
      expect(score.factors.every((factor) => factor.score === null)).toBe(true);
    }
  });

  it("gives no number when the map lookup failed, since most of the score rests on it", () => {
    const score = calculateProfileScore(spot({ map: false, water: null, road: null }), getProfileById("field-research"));
    expect(score.total).toBeNull();
    expect(score.recommendation).toBe("No score yet: only 2 of 5 checks came back for this spot.");
    expect(score.factors.find((factor) => factor.key === "waterProximity")?.detail).toContain("didn't answer");
    const overview = buildAnalysisOverview({
      geodata: spot({ map: false, water: null, road: null }), score, profile: getProfileById("field-research"),
      locationName: "Here", loading: false, error: null,
    });
    expect(overview.summary).toContain("No score yet");
    expect(overview.dataGaps.join(" ")).toContain("Aquatic features: no data came back");
  });

  it("averages the rest when one check is missing, and says so", () => {
    const known = calculateProfileScore(spot({ cover: { Vegetation: 100 } }), getProfileById("field-research"));
    const noWeather = calculateProfileScore(spot({ cover: { Vegetation: 100 }, tempC: null }), getProfileById("field-research"));
    expect(describeScoreBasis(known)).toBeNull();
    expect(noWeather.total).not.toBeNull();
    expect(describeScoreBasis(noWeather)).toBe("based on 4 of 5 checks");
  });

  it("reads 'none mapped' as at least as far as the map was searched", () => {
    const factor = (key: string, geodata: GeodataResult) =>
      calculateProfileScore(geodata, getProfileById("field-research")).factors.find((item) => item.key === key)?.score;
    expect(factor("waterProximity", spot({ water: null }))).toBe(factor("waterProximity", spot({ water: 12 })));
  });
});
