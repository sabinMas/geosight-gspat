import { countNearbyHeatSpots, describeHeatSpots } from "@/lib/fire-detections";
import { NEARBY_DISASTER_KM, alertLevelRank, nearbyDisasters } from "@/lib/disaster-alerts";
import { DEFAULT_PROFILE } from "@/lib/profiles";
import { describeFlood, floodLevel } from "@/lib/flood-risk";
import { formatDistanceKm, getNearestStreamGauge } from "@/lib/stream-gauges";
import {
  formatDistance,
  formatHeight,
  formatRain,
  formatTemp,
  unitsFor,
  type UnitSystem,
} from "@/lib/units";
import { clamp } from "@/lib/utils";
import {
  GdacsAlertSummary,
  GeodataResult,
  HazardDomainScore,
  HazardResilienceSummary,
  HazardRiskTier,
  LandCoverBucket,
  MissionProfile,
  ScoringFactor,
  SiteFactorScore,
  SiteScore,
} from "@/types";

type DistanceSource = "water" | "power" | "road";

/** Below this share of known weight, a total would mostly be guesswork, so none is given. */
export const MIN_KNOWN_WEIGHT = 0.7;

/** How far around the spot the server looks for mapped roads, water and power lines. */
const MAP_SEARCH_RADIUS_KM = 12;

/**
 * A weighted average of the parts that are known. Null when less than half of
 * the weight is known, so one small part can't stand for the whole.
 */
function blend(parts: Array<[score: number | null, weight: number]>): number | null {
  const known = parts.filter((part): part is [number, number] => part[0] !== null);
  const weight = known.reduce((sum, [, w]) => sum + w, 0);
  const all = parts.reduce((sum, [, w]) => sum + w, 0);
  if (weight === 0 || weight < all / 2) return null;
  return Math.round(known.reduce((sum, [score, w]) => sum + score * w, 0) / weight);
}

export function scoreCountSignal(count: number, idealCount: number, maxUsefulCount?: number): number;
export function scoreCountSignal(count: number | null, idealCount: number, maxUsefulCount?: number): number | null;
export function scoreCountSignal(
  count: number | null,
  idealCount: number,
  maxUsefulCount: number = idealCount * 2,
) {
  if (count === null) {
    return null;
  }

  if (count <= 0) {
    return 15;
  }

  if (count >= idealCount) {
    return 100;
  }

  const effectiveIdeal = Math.max(idealCount, 1);
  const effectiveMax = Math.max(maxUsefulCount, effectiveIdeal);
  const ratio = Math.min(count, effectiveIdeal) / effectiveIdeal;
  const scaled = 15 + ratio * 85;

  return clamp(
    Math.round(count >= effectiveMax ? 100 : scaled),
    15,
    100,
  );
}

export function scoreFromDistance(
  distanceKm: number,
  idealKm: number,
  cutoffKm: number,
  direction?: "near" | "far",
): number;
export function scoreFromDistance(
  distanceKm: number | null,
  idealKm: number,
  cutoffKm: number,
  direction?: "near" | "far",
): number | null;
export function scoreFromDistance(
  distanceKm: number | null,
  idealKm: number,
  cutoffKm: number,
  direction: "near" | "far" = "near",
) {
  if (distanceKm === null) {
    return null;
  }

  if (direction === "far") {
    if (distanceKm >= idealKm) {
      return 100;
    }

    if (distanceKm <= cutoffKm) {
      return 15;
    }

    const ratio = (distanceKm - cutoffKm) / (idealKm - cutoffKm);
    return clamp(Math.round(ratio * 100), 15, 100);
  }

  if (distanceKm <= idealKm) {
    return 100;
  }

  if (distanceKm >= cutoffKm) {
    return 15;
  }

  const ratio = 1 - (distanceKm - idealKm) / (cutoffKm - idealKm);
  return clamp(Math.round(ratio * 100), 15, 100);
}

export function scoreTerrain(elevation: number, mode?: string): number;
export function scoreTerrain(elevation: number | null, mode?: string): number | null;
export function scoreTerrain(elevation: number | null, mode: string = "cooling"): number | null {
  if (elevation === null) {
    return null;
  }

  if (mode === "buildability") {
    if (elevation < 140) {
      return 88;
    }
    if (elevation < 320) {
      return 72;
    }
    if (elevation < 550) {
      return 50;
    }
    return 30;
  }

  if (mode === "terrainVariety") {
    if (elevation < 80) {
      return 42;
    }
    if (elevation < 220) {
      return 70;
    }
    // Higher ground isn't a worse place to hike, so the score levels off here.
    return 88;
  }

  if (elevation < 120) {
    return 90;
  }

  if (elevation < 260) {
    return 74;
  }

  if (elevation < 500) {
    return 48;
  }

  return 30;
}

function scoreDischargeVolume(dischargeCfs: number | null) {
  if (dischargeCfs === null) {
    return null;
  }

  if (dischargeCfs >= 10_000) {
    return 100;
  }
  if (dischargeCfs >= 3_000) {
    return 90;
  }
  if (dischargeCfs >= 1_000) {
    return 78;
  }
  if (dischargeCfs >= 250) {
    return 64;
  }
  if (dischargeCfs >= 50) {
    return 48;
  }

  return 28;
}

/** Every input is today's: mean temperature, cooling degree days and rain or snow. */
export function scoreClimate(
  tempC: number | null,
  coolingDegreeDays: number | null,
  precipitationMm: number | null,
  mode: string = "cooling",
) {
  if (mode === "outdoor") {
    if (tempC === null) return null;
    const tempScore = clamp(100 - Math.abs(tempC - 15) * 7, 30, 100);
    // 5 mm is a wet day and 15 mm a washout.
    const precipitationScore =
      precipitationMm === null ? null : clamp(100 - precipitationMm * 5, 25, 100);
    return blend([[tempScore, 0.6], [precipitationScore, 0.4]]);
  }

  if (tempC === null || coolingDegreeDays === null) {
    return null;
  }

  const tempScore = clamp(100 - Math.abs(tempC - 12) * 8, 25, 100);
  const cddScore = clamp(100 - coolingDegreeDays * 6, 20, 100);
  return Math.round(tempScore * 0.55 + cddScore * 0.45);
}

function landCoverLookup(classification: LandCoverBucket[]) {
  return Object.fromEntries(
    classification.map((bucket) => [bucket.label.toLowerCase(), bucket.value]),
  );
}

export function scoreLandCover(
  classification: LandCoverBucket[],
  mode: string = "developed",
) {
  if (!classification.length) {
    return null;
  }

  const lookup = landCoverLookup(classification);

  if (mode === "natural") {
    const natural =
      (lookup["vegetation"] ?? 0) +
      (lookup["forest"] ?? 0) +
      (lookup["water"] ?? 0) * 0.8 +
      (lookup["barren"] ?? 0) * 0.6 +
      (lookup["agricultural"] ?? 0) * 0.4 +
      // Bare rock and beaches share this bucket with factories and quarries.
      (lookup["barren/industrial"] ?? 0) * 0.2;
    return clamp(Math.round(20 + natural * 0.8 - (lookup["urban"] ?? 0) * 0.2), 15, 100);
  }

  if (mode === "vegetation") {
    const vegetation =
      (lookup["vegetation"] ?? 0) +
      (lookup["forest"] ?? 0) +
      (lookup["agricultural"] ?? 0) * 0.3;
    const constrained =
      (lookup["urban"] ?? 0) * 0.8 +
      (lookup["barren"] ?? 0) * 0.4 +
      (lookup["barren/industrial"] ?? 0) * 0.5;
    return clamp(Math.round(38 + vegetation * 0.9 - constrained * 0.35), 15, 100);
  }

  if (mode === "residential") {
    const favorable =
      (lookup["urban"] ?? 0) * 0.65 +
      (lookup["vegetation"] ?? 0) * 0.4 +
      (lookup["barren"] ?? 0) * 0.3;
    const constrained =
      (lookup["water"] ?? 0) +
      (lookup["forest"] ?? 0) * 0.55 +
      (lookup["barren/industrial"] ?? 0) * 0.35;
    return clamp(Math.round(52 + favorable * 0.6 - constrained * 0.45), 15, 100);
  }

  if (mode === "commercial") {
    const favorable =
      (lookup["urban"] ?? 0) +
      (lookup["barren/industrial"] ?? 0) * 0.9 +
      (lookup["barren"] ?? 0) * 0.5;
    const constrained =
      (lookup["water"] ?? 0) +
      (lookup["forest"] ?? 0) * 0.6 +
      (lookup["agricultural"] ?? 0) * 0.4;
    return clamp(Math.round(50 + favorable * 0.7 - constrained * 0.5), 15, 100);
  }

  const preferred =
    (lookup["barren"] ?? 0) +
    (lookup["barren/industrial"] ?? 0) +
    (lookup["urban"] ?? 0) * 0.8;
  const constrained =
    (lookup["vegetation"] ?? 0) * 0.8 +
    (lookup["forest"] ?? 0) +
    (lookup["agricultural"] ?? 0) * 0.9 +
    (lookup["water"] ?? 0) * 0.7;

  return clamp(Math.round(60 + preferred * 0.8 - constrained * 0.45), 10, 100);
}

/** True when the server's OpenStreetMap lookup answered, so a missing feature means "none mapped". */
function mapLookupAnswered(geodata: GeodataResult) {
  return geodata.amenities.commercialCount !== null;
}

/**
 * How far the map was searched, by the server or else by this device, which
 * looks for roads and water closer in. Null when neither got an answer.
 */
function searchedRadiusKm(geodata: GeodataResult, source: DistanceSource): number | null {
  if (mapLookupAnswered(geodata)) return MAP_SEARCH_RADIUS_KM;
  return geodata.fieldAccess && source !== "power" ? geodata.fieldAccess.searchRadiusM / 1000 : null;
}

/**
 * Distance to the nearest mapped feature. When the map answered and has none,
 * the nearest is at least as far as the search reached; when it didn't answer,
 * the distance is unknown.
 */
function knownDistanceKm(geodata: GeodataResult, source: DistanceSource): number | null {
  return getDistanceReading(geodata, source).distanceKm ?? searchedRadiusKm(geodata, source);
}

function getDistanceReading(geodata: GeodataResult, source: DistanceSource) {
  if (source === "water") {
    return geodata.nearestWaterBody;
  }
  if (source === "power") {
    return geodata.nearestPower;
  }
  return geodata.nearestRoad;
}

function dominantLandCover(classification: LandCoverBucket[]) {
  if (!classification.length) {
    return null;
  }

  return [...classification].sort((a, b) => b.value - a.value)[0];
}

export function scoreBroadbandAvailability(
  geodata: GeodataResult,
  mode: "data_center" | "residential" = "residential",
) {
  const broadband = geodata.broadband;
  if (geodata.sources.broadband.status === "unavailable" || !broadband) {
    return null;
  }

  if (broadband.kind === "regional_household_baseline") {
    const fixedCoverage = broadband.fixedBroadbandCoveragePercent ?? 0;
    const mobileCoverage = broadband.mobileBroadbandCoveragePercent ?? 0;
    const fixedScore = clamp(Math.round((fixedCoverage / 100) * 100), 20, 100);
    const mobileScore = clamp(Math.round((mobileCoverage / 100) * 100), 20, 100);

    return mode === "data_center"
      ? clamp(Math.round(fixedScore * 0.8 + mobileScore * 0.2), 20, 100)
      : clamp(Math.round(fixedScore * 0.65 + mobileScore * 0.35), 20, 100);
  }

  const downloadMbps = broadband.maxDownloadSpeed;
  const uploadMbps = broadband.maxUploadSpeed;
  const providerCount = broadband.providerCount;
  const technologyBonus = broadband.hasFiber
    ? 8
    : broadband.technologies.includes("cable")
      ? 4
      : broadband.technologies.includes("fixed_wireless")
        ? -2
        : 0;

  if (mode === "data_center") {
    const downloadScore =
      downloadMbps > 0 ? clamp(Math.round((downloadMbps / 1_000) * 100), 25, 100) : 60;
    const uploadScore =
      uploadMbps > 0 ? clamp(Math.round((uploadMbps / 500) * 100), 20, 100) : 55;
    const providerScore = scoreCountSignal(providerCount, 3, 5);

    return clamp(
      Math.round(downloadScore * 0.45 + uploadScore * 0.25 + providerScore * 0.3 + technologyBonus),
      15,
      100,
    );
  }

  const downloadScore =
    downloadMbps > 0 ? clamp(Math.round((downloadMbps / 300) * 100), 25, 100) : 60;
  const uploadScore =
    uploadMbps > 0 ? clamp(Math.round((uploadMbps / 40) * 100), 25, 100) : 58;
  const providerScore = scoreCountSignal(providerCount, 2, 4);

  return clamp(
    Math.round(downloadScore * 0.45 + uploadScore * 0.2 + providerScore * 0.35 + technologyBonus),
    15,
    100,
  );
}

export function scoreFloodRisk(geodata: GeodataResult) {
  if (geodata.sources.floodZone.status === "unavailable") {
    return 60;
  }

  const floodZone = geodata.floodZone;
  // A GloFAS river-discharge forecast is not a mapped flood zone; score it as unknown.
  if (!floodZone?.floodZone || floodZone.source === "glofas") {
    return 58;
  }

  const level = floodLevel(floodZone);
  return level === "high" ? 0 : level === "low" ? 100 : 65;
}

export function scoreAirQualityContext(geodata: GeodataResult) {
  if (geodata.airQuality) {
    switch (geodata.airQuality.aqiCategory) {
      case "Good":
        return 94;
      case "Moderate":
        return 78;
      case "Unhealthy for Sensitive Groups":
        return 58;
      case "Unhealthy":
        return 34;
      case "Very Unhealthy":
        return 18;
      case "Hazardous":
        return 10;
      default:
        return 60;
    }
  }

  const openMeteoAqi = geodata.climate.airQualityIndex;
  if (openMeteoAqi === null) {
    return 60;
  }

  if (openMeteoAqi <= 50) {
    return 88;
  }
  if (openMeteoAqi <= 100) {
    return 72;
  }
  if (openMeteoAqi <= 150) {
    return 52;
  }
  if (openMeteoAqi <= 200) {
    return 32;
  }

  return 18;
}

export function scoreContaminationRisk(geodata: GeodataResult) {
  if (geodata.sources.epaHazards.status === "unavailable") {
    return 60;
  }

  const hazards = geodata.epaHazards;
  if (!hazards) {
    return 58;
  }

  const superfundPenalty = Math.min(hazards.superfundCount * 10, 35);
  const triPenalty = Math.min(hazards.triCount * 3, 15);
  const proximityPenalty =
    hazards.nearestSuperfundDistanceKm !== null && hazards.nearestSuperfundDistanceKm <= 10
      ? 28
      : 0;

  return clamp(Math.round(95 - superfundPenalty - triPenalty - proximityPenalty), 15, 100);
}

export function scoreWaterAccess(geodata: GeodataResult) {
  const waterDistance = knownDistanceKm(geodata, "water");
  const nearestGauge = getNearestStreamGauge(geodata);

  const mappedWaterScore = scoreFromDistance(waterDistance, 1, 15);
  if (!nearestGauge) return mappedWaterScore;

  return blend([
    [mappedWaterScore, 0.45],
    [scoreFromDistance(nearestGauge.distanceKm, 4, 35), 0.25],
    [scoreDischargeVolume(nearestGauge.dischargeCfs), 0.3],
  ]);
}

function scoreGroundwaterDepth(
  geodata: GeodataResult,
  mode: "data_center" | "residential" = "data_center",
) {
  const currentLevelFt = geodata.groundwater.nearestWell?.currentLevelFt;
  if (currentLevelFt === null || currentLevelFt === undefined) {
    return null;
  }

  if (mode === "residential") {
    if (currentLevelFt >= 10 && currentLevelFt <= 40) {
      return 90;
    }
    if (currentLevelFt > 40 && currentLevelFt <= 80) {
      return 70;
    }
    return 50;
  }

  if (currentLevelFt > 50) {
    return 100;
  }
  if (currentLevelFt >= 30) {
    return 80;
  }
  if (currentLevelFt >= 15) {
    return 60;
  }
  return 40;
}

function getHydrologicGroupCode(group: string | null) {
  if (!group) {
    return null;
  }

  return group.toUpperCase().match(/[ABCD]/)?.[0] ?? null;
}

function scoreSoilBuildability(geodata: GeodataResult) {
  const soil = geodata.soilProfile;
  if (!soil) {
    return null;
  }

  const hydrologicGroup = getHydrologicGroupCode(soil.hydrologicGroup);
  const drainageClass = soil.drainageClass?.toLowerCase() ?? "";

  if (hydrologicGroup === "A" && drainageClass.includes("well drained")) {
    return 95;
  }
  if (hydrologicGroup === "B" && drainageClass.includes("moderately well")) {
    return 80;
  }
  if (hydrologicGroup === "C") {
    return 55;
  }
  if (
    hydrologicGroup === "D" &&
    (drainageClass.includes("poorly drained") || drainageClass.includes("very poorly"))
  ) {
    return 30;
  }
  if (hydrologicGroup === "A") {
    return 88;
  }
  if (hydrologicGroup === "B") {
    return 72;
  }
  if (hydrologicGroup === "D") {
    return 35;
  }
  if (drainageClass.includes("poorly drained")) {
    return 40;
  }

  return 60;
}

/**
 * How much the lay of the land adds for someone on foot. Slopes are more
 * interesting than flat ground, up to where they stop being walkable. This is
 * interest, not ease: describeSlope says how hard the going is.
 */
export function scoreSlopeInterest(slopeDegrees: number | null): number | null {
  if (slopeDegrees === null) return null;
  if (slopeDegrees < 2) return 45;
  if (slopeDegrees < 5) return 60;
  if (slopeDegrees < 15) return 82;
  if (slopeDegrees < 30) return 95;
  if (slopeDegrees < 40) return 75;
  return 45;
}

export function describeSlope(slopeDegrees: number): string {
  if (slopeDegrees < 5) return "flat to gentle, easy going";
  if (slopeDegrees < 15) return "a steady climb";
  if (slopeDegrees < 30) return "steep, hard going";
  if (slopeDegrees < 40) return "very steep, slow and tiring";
  return "too steep to walk in most places";
}

function scoreSlopeRuggedness(slopeDegrees: number | null, tri: number | null) {
  if (slopeDegrees === null || tri === null) {
    return null;
  }

  // Excellent buildability: flat & smooth
  if (slopeDegrees < 5 && tri < 15) {
    return 90;
  }

  // Good buildability: moderate slope & ruggedness
  if (slopeDegrees < 15 && tri < 30) {
    return 72;
  }

  // Challenging buildability: steeper terrain
  if (slopeDegrees < 30 && tri < 50) {
    return 50;
  }

  // Very steep & rugged: difficult development
  return 35;
}

function scoreHazardAlerts(hazardAlerts: GdacsAlertSummary | null): number {
  if (hazardAlerts === null) {
    return 70;
  }

  // The feed covers the whole world, so only disasters near this spot count.
  const nearby = nearbyDisasters(hazardAlerts);
  if (nearby.length === 0) {
    return 85;
  }

  const worst = alertLevelRank(nearby[0]);
  return worst === 3 ? 25 : worst === 2 ? 50 : 65;
}

export function scoreSeismicRisk(geodata: GeodataResult) {
  const pga = geodata.seismicDesign?.pga;
  if (pga === null || pga === undefined) {
    return 60;
  }

  if (pga < 0.05) {
    return 95;
  }
  if (pga < 0.15) {
    return 80;
  }
  if (pga <= 0.4) {
    return 55;
  }
  return 30;
}

function scoreCustomMetric(
  geodata: GeodataResult,
  metric: string,
  params: ScoringFactor["params"] = {},
): number | null {
  const roadDistance = knownDistanceKm(geodata, "road");
  const powerDistance = knownDistanceKm(geodata, "power");
  const topLandCover = dominantLandCover(geodata.landClassification);
  const urbanScore = scoreLandCover(geodata.landClassification, "commercial");
  const amenitySignals = geodata.amenities;
  const addCounts = (...counts: Array<number | null>) =>
    counts.every((count) => count === null)
      ? null
      : counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);

  switch (metric) {
    case "waterAccess":
      return scoreWaterAccess(geodata);
    case "terrainVariety":
      return scoreTerrain(geodata.elevationMeters, "terrainVariety");
    case "slopeInterest":
      return scoreSlopeInterest(geodata.terrainDerivatives?.slopeDegrees ?? null);
    case "remoteness":
      return blend([
        [scoreFromDistance(roadDistance, 6, 0.7, "far"), 0.75],
        [scoreCountSignal(amenitySignals.trailheadCount, 4, 10), 0.25],
      ]);
    case "trailAccess":
      // Primary signal: OSM-mapped trailheads and named hiking paths in the area.
      // Secondary: road proximity, since vehicular access is still needed to reach most trailheads.
      return blend([
        [scoreCountSignal(amenitySignals.trailheadCount, 3, 12), 0.65],
        [scoreFromDistance(roadDistance, 2, 16), 0.35],
      ]);
    case "floodRisk":
      // A river-discharge forecast isn't a mapped flood zone, so it counts as unknown.
      return geodata.sources.floodZone.status !== "unavailable" &&
        geodata.floodZone?.floodZone &&
        geodata.floodZone.source !== "glofas"
        ? scoreFloodRisk(geodata)
        : null;
    case "groundwaterDepth":
      return scoreGroundwaterDepth(
        geodata,
        String(params.mode ?? "data_center") === "residential"
          ? "residential"
          : "data_center",
      );
    case "soilBuildability":
      return scoreSoilBuildability(geodata);
    case "slopeRuggedness":
      return scoreSlopeRuggedness(
        geodata.terrainDerivatives?.slopeDegrees ?? null,
        geodata.terrainDerivatives?.terrainRuggednessIndex ?? null,
      );
    case "seismicRisk":
      return geodata.seismicDesign?.pga != null ? scoreSeismicRisk(geodata) : null;
    case "broadbandConnectivity":
      return scoreBroadbandAvailability(
        geodata,
        String(params.mode ?? "residential") === "data_center" ? "data_center" : "residential",
      );
    case "airQuality":
      return geodata.airQuality || geodata.climate.airQualityIndex !== null
        ? scoreAirQualityContext(geodata)
        : null;
    case "contaminationRisk":
      return geodata.epaHazards && geodata.sources.epaHazards.status !== "unavailable"
        ? scoreContaminationRisk(geodata)
        : null;
    case "hazardAlerts":
      return geodata.hazardAlerts ? scoreHazardAlerts(geodata.hazardAlerts) : null;
    case "amenities":
      return blend([
        [
          scoreCountSignal(
            addCounts(
              amenitySignals.foodAndDrinkCount,
              amenitySignals.transitStopCount,
              amenitySignals.parkCount,
            ),
            12,
            28,
          ),
          0.65,
        ],
        [scoreFromDistance(roadDistance, 1.5, 12), 0.2],
        [urbanScore, 0.15],
      ]);
    case "commercialDemand":
      return blend([
        [
          scoreCountSignal(
            addCounts(amenitySignals.commercialCount, amenitySignals.foodAndDrinkCount),
            18,
            40,
          ),
          0.55,
        ],
        [scoreFromDistance(roadDistance, 1.2, 12), 0.2],
        [urbanScore, 0.25],
      ]);
    case "commercialDensity":
      return blend([
        [scoreCountSignal(amenitySignals.commercialCount, 12, 28), 0.55],
        [urbanScore, 0.2],
        [scoreFromDistance(powerDistance, 2, 18), 0.25],
      ]);
    case "landCost":
      return blend([
        [scoreFromDistance(roadDistance, 2.5, 16), 0.45],
        [urbanScore, 0.25],
        [scoreFromDistance(powerDistance, 3.5, 20), 0.3],
      ]);
    default:
      return topLandCover?.label.toLowerCase().includes("water")
        ? 40
        : scoreLandCover(geodata.landClassification, "vegetation");
  }
}

const NONE_FOUND: Record<DistanceSource, string> = {
  water: "No mapped water found in the OpenStreetMap search area.",
  power: "No mapped power lines found in the OpenStreetMap search area.",
  road: "No mapped roads found in the OpenStreetMap search area.",
};

/** A nearest-feature line that says "none found" instead of "unknown distance". */
export function describeNearestFeature(
  feature: { name: string; distanceKm: number | null },
  source: DistanceSource,
  units: UnitSystem = "metric",
) {
  if (feature.distanceKm === null) {
    return NONE_FOUND[source] ?? NONE_FOUND.road;
  }
  return `${feature.name}, ${formatDistance(feature.distanceKm, units)} away.`;
}

/** Only the weather readings that came back, or a plain note when none did. */
export function describeClimateReading(
  climate: GeodataResult["climate"],
  units: UnitSystem = "metric",
) {
  const parts = [
    climate.averageTempC !== null ? `average ${formatTemp(climate.averageTempC, units)}` : null,
    climate.precipitationMm !== null
      ? `${formatRain(climate.precipitationMm, units)} of rain or snow`
      : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Today: ${parts.join(", ")}.` : "Weather not available for this spot right now.";
}

function buildFactorDetail(geodata: GeodataResult, factor: ScoringFactor) {
  const units = unitsFor(geodata.coordinates);
  if (factor.scoreFn === "distance") {
    const source = factor.params.source as DistanceSource;
    const knownKm = knownDistanceKm(geodata, source);
    if (knownKm === null) {
      return "Not checked: OpenStreetMap didn't answer.";
    }
    if (getDistanceReading(geodata, source).distanceKm === null) {
      return `None mapped within ${formatDistance(knownKm, units)}.`;
    }
    return describeNearestFeature(getDistanceReading(geodata, source), source, units);
  }

  if (factor.scoreFn === "elevation") {
    return geodata.elevationMeters === null
      ? "Elevation unavailable."
      : `Elevation ${formatHeight(geodata.elevationMeters, units)}.`;
  }

  if (factor.scoreFn === "climate") {
    return describeClimateReading(geodata.climate, units);
  }

  if (factor.scoreFn === "landcover") {
    const dominant = dominantLandCover(geodata.landClassification);
    return dominant
      ? `Dominant cover: ${dominant.label} (${dominant.value}%).`
      : "Land cover unavailable.";
  }

  if (factor.scoreFn === "custom") {
    switch (String(factor.params.metric ?? "")) {
      case "waterAccess": {
        const nearestGauge = getNearestStreamGauge(geodata);
        const waterLine = describeNearestFeature(geodata.nearestWaterBody, "water", units).replace(/\.$/, "");
        if (!nearestGauge) {
          return `${waterLine}; no USGS stream gauge in range.`;
        }

        return `${waterLine}; nearest USGS gauge ${nearestGauge.siteName} (${formatDistance(nearestGauge.distanceKm, units)}) reporting ${
          nearestGauge.dischargeCfs === null
            ? "unknown discharge"
            : `${nearestGauge.dischargeCfs.toLocaleString()} cfs`
        }.`;
      }
      case "floodRisk":
        return `${describeFlood(geodata)}.`;
      case "groundwaterDepth":
        return geodata.groundwater.nearestWell
          ? `${geodata.groundwater.nearestWell.siteName} at ${formatDistance(geodata.groundwater.nearestWell.distanceKm, units)} reports water ${geodata.groundwater.nearestWell.currentLevelFt === null ? "level unavailable" : `${geodata.groundwater.nearestWell.currentLevelFt.toFixed(1)} ft below land surface`}.`
          : "Groundwater monitoring well data unavailable.";
      case "soilBuildability":
        return geodata.soilProfile
          ? `${geodata.soilProfile.mapUnitName ?? "Mapped soil unit"}; drainage ${geodata.soilProfile.drainageClass ?? "not reported"}, hydrologic group ${geodata.soilProfile.hydrologicGroup ?? "not reported"}, bedrock ${geodata.soilProfile.depthToBedrockCm === null ? "not reported" : `${(geodata.soilProfile.depthToBedrockCm / 30.48).toFixed(1)} ft below surface`}.`
          : "Soil profile unavailable.";
      case "slopeRuggedness":
        return geodata.terrainDerivatives
          ? `Slope ${geodata.terrainDerivatives.slopeDegrees?.toFixed(1) ?? "?"} degrees, terrain ruggedness index ${geodata.terrainDerivatives.terrainRuggednessIndex?.toFixed(1) ?? "?"} m.`
          : "Terrain derivatives unavailable.";
      case "slopeInterest": {
        const slope = geodata.terrainDerivatives?.slopeDegrees;
        return typeof slope === "number"
          ? `Slope ${Math.round(slope)} degrees at the spot: ${describeSlope(slope)}.`
          : "Slope unavailable.";
      }
      case "terrainVariety":
        return geodata.elevationMeters === null
          ? "Elevation unavailable."
          : `Elevation ${formatHeight(geodata.elevationMeters, units)}.`;
      case "seismicRisk":
        return geodata.seismicDesign?.pga !== null && geodata.seismicDesign?.pga !== undefined
          ? `USGS design values: PGA ${geodata.seismicDesign.pga.toFixed(2)} g, Ss ${geodata.seismicDesign.ss === null ? "--" : geodata.seismicDesign.ss.toFixed(2)} g, S1 ${geodata.seismicDesign.s1 === null ? "--" : geodata.seismicDesign.s1.toFixed(2)} g.`
          : "USGS seismic design parameters unavailable.";
      case "broadbandConnectivity":
        if (!geodata.broadband) {
          return "Broadband availability unavailable for this point.";
        }
        if (geodata.broadband.kind === "regional_household_baseline") {
          return `${geodata.broadband.regionLabel} country-level Eurostat baseline: ${
            geodata.broadband.fixedBroadbandCoveragePercent === null
              ? "fixed broadband share unavailable"
              : `${geodata.broadband.fixedBroadbandCoveragePercent.toFixed(1)}% of households report fixed broadband`
          } and ${
            geodata.broadband.mobileBroadbandCoveragePercent === null
              ? "mobile broadband share unavailable"
              : `${geodata.broadband.mobileBroadbandCoveragePercent.toFixed(1)}% report mobile broadband`
          } (${geodata.broadband.referenceYear ?? "latest available year"}). This is national baseline context, not point-specific service availability.`;
        }
        return `${geodata.broadband.providerCount} providers, up to ${
          geodata.broadband.maxDownloadSpeed > 0
            ? `${geodata.broadband.maxDownloadSpeed.toLocaleString()} Mbps down`
            : "unknown download"
        } / ${
          geodata.broadband.maxUploadSpeed > 0
            ? `${geodata.broadband.maxUploadSpeed.toLocaleString()} Mbps up`
            : "unknown upload"
        }; technologies ${geodata.broadband.technologies.join(", ") || "unclassified"}.`;
      case "airQuality":
        return geodata.airQuality
          ? `${geodata.airQuality.stationName} reports PM2.5 ${
              geodata.airQuality.pm25 === null ? "--" : `${geodata.airQuality.pm25} ug/m3`
            } and PM10 ${
              geodata.airQuality.pm10 === null ? "--" : `${geodata.airQuality.pm10} ug/m3`
            } (${geodata.airQuality.aqiCategory}).`
          : geodata.climate.airQualityIndex === null
            ? "Air-quality station coverage unavailable."
            : `OpenAQ station unavailable; Open-Meteo current AQI ${geodata.climate.airQualityIndex}.`;
      case "contaminationRisk":
        if (geodata.sources.epaHazards.status === "unavailable") {
          return "EPA contamination screening unavailable for this location.";
        }
        return geodata.epaHazards
          ? `${geodata.epaHazards.superfundCount} Superfund sites and ${geodata.epaHazards.triCount} TRI facilities within ~50 km; nearest Superfund site ${
              geodata.epaHazards.nearestSuperfundName ?? "unknown"
            } at ${
              geodata.epaHazards.nearestSuperfundDistanceKm === null
                ? "unknown distance"
                : formatDistanceKm(geodata.epaHazards.nearestSuperfundDistanceKm)
            }.`
          : "EPA contamination screening unavailable.";
      case "hazardAlerts": {
        const alerts = geodata.hazardAlerts;
        if (!alerts) {
          return "GDACS global disaster alert data unavailable for this point.";
        }
        const nearest = alerts.nearestAlert;
        const nearestDesc = nearest
          ? ` Nearest: ${nearest.eventLabel} (${nearest.alertLevel}) at ${nearest.distanceKm === null ? "unknown distance" : `${nearest.distanceKm.toFixed(0)} km`}.`
          : "";
        return `${alerts.totalCurrentAlerts} current global alerts (${alerts.redCurrentAlerts} red, ${alerts.orangeCurrentAlerts} orange).${nearestDesc}`;
      }
      case "amenities":
        return `${geodata.amenities.foodAndDrinkCount ?? "?"} food/drink venues, ${geodata.amenities.transitStopCount ?? "?"} transit stops, ${geodata.amenities.parkCount ?? "?"} parks.`;
      case "commercialDemand":
      case "commercialDensity":
        return `${geodata.amenities.commercialCount ?? "?"} mapped commercial venues and ${geodata.amenities.foodAndDrinkCount ?? "?"} food/drink venues nearby.`;
      case "remoteness":
        return geodata.amenities.trailheadCount === null
          ? "Trailheads not checked."
          : `${geodata.amenities.trailheadCount} mapped trailheads or recreation access points in the area.`;
      case "trailAccess": {
        const trailheadCount = geodata.amenities.trailheadCount;
        const roadDist = geodata.nearestRoad.distanceKm;
        const trailPart =
          trailheadCount === null
            ? "Trailheads not checked"
            : trailheadCount === 0
              ? "0 mapped trailheads or named hiking paths in the OSM query area"
              : `${trailheadCount} mapped trailhead${trailheadCount !== 1 ? "s" : ""} or named hiking path${trailheadCount !== 1 ? "s" : ""} in the OSM query area`;
        const searchedKm = searchedRadiusKm(geodata, "road");
        const roadPart =
          roadDist !== null
            ? `nearest road ${formatDistance(roadDist, units)}`
            : searchedKm === null
              ? "roads not checked"
              : `no road mapped within ${formatDistance(searchedKm, units)}`;
        return `${trailPart}; ${roadPart}.`;
      }
      default:
        return factor.description;
    }
  }

  return factor.description;
}

type FactorEvidenceResult = Pick<
  SiteFactorScore,
  "evidenceKind" | "evidenceLabel" | "evidenceExplanation" | "sourceIds" | "sourceLastUpdated" | "proxyReason"
>;

const EVIDENCE_DIRECT_LIVE = "Scored from a live reading, or from the nearest feature on the map, just as the source gave it.";
const EVIDENCE_DERIVED_MULTI = "Live readings turned into a score. The readings themselves are in the text above.";
const EVIDENCE_DERIVED_COMPUTED = "Worked out from several live readings, not one.";

function buildFactorEvidence(factor: ScoringFactor): FactorEvidenceResult {
  if (factor.scoreFn === "distance") {
    return {
      evidenceKind: "direct_live",
      evidenceLabel: "From live data",
      evidenceExplanation: EVIDENCE_DIRECT_LIVE,
      sourceIds: ["osm-overpass"],
      sourceLastUpdated: "live",
    };
  }

  if (factor.scoreFn === "elevation") {
    return {
      evidenceKind: "direct_live",
      evidenceLabel: "From live data",
      evidenceExplanation: EVIDENCE_DIRECT_LIVE,
      sourceIds: ["usgs-epqs", "opentopodata"],
      sourceLastUpdated: "2024",
    };
  }

  if (factor.scoreFn === "climate") {
    return {
      evidenceKind: "direct_live",
      evidenceLabel: "From live data",
      evidenceExplanation: EVIDENCE_DIRECT_LIVE,
      sourceIds: ["open-meteo"],
      sourceLastUpdated: "2024-12",
    };
  }

  if (factor.scoreFn === "landcover") {
    return {
      evidenceKind: "derived_live",
      evidenceLabel: "Worked out from live data",
      evidenceExplanation:
        "This factor is scored from land-cover analysis derived from live or recently fetched map context rather than a single raw measurement.",
      sourceIds: [],
    };
  }

  if (factor.scoreFn === "custom") {
    switch (String(factor.params.metric ?? "")) {
      case "floodRisk":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["fema-nfhl"],
          sourceLastUpdated: "2024-Q3",
        };
      case "groundwaterDepth":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["usgs-groundwater"],
          sourceLastUpdated: "2023",
          proxyReason:
            "Groundwater level from nearest USGS monitoring well; well density and aquifer type vary by region",
        };
      case "soilBuildability":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["nrcs-ssurgo"],
          sourceLastUpdated: "2023",
          proxyReason:
            "Soil survey data; site-specific conditions may vary from mapped unit",
        };
      case "slopeInterest":
      case "slopeRuggedness":
        return {
          evidenceKind: "direct_live",
          evidenceLabel: "From live data",
          evidenceExplanation:
            "This factor is scored from a 3x3 elevation grid around the spot: slope via Horn's method (gradient direction and magnitude) and terrain ruggedness via TRI (mean absolute elevation difference from center cell).",
          sourceIds: ["usgs-epqs"],
          sourceLastUpdated: "2024",
        };
      case "seismicRisk":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["usgs-seismic-design"],
          sourceLastUpdated: "2023",
          proxyReason:
            "Based on probabilistic seismic hazard maps; not a real-time earthquake feed",
        };
      case "broadbandConnectivity":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["fcc-broadband", "eurostat"],
          sourceLastUpdated: "2024",
        };
      case "airQuality":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["openaq", "open-meteo"],
          sourceLastUpdated: "2024-12",
        };
      case "contaminationRisk":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["epa-envirofacts"],
          sourceLastUpdated: "2024-12",
        };
      case "waterAccess":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["usgs-streamgauges", "osm-overpass"],
          sourceLastUpdated: "live",
        };
      case "trailAccess":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_MULTI,
          sourceIds: ["osm-overpass"],
          sourceLastUpdated: "live",
        };
      case "hazardAlerts":
        return {
          evidenceKind: "direct_live",
          evidenceLabel: "From live data",
          evidenceExplanation:
            "This factor is scored from the GDACS live global disaster alert feed, using current alert counts and severity levels at the time of the request.",
          sourceIds: ["gdacs"],
          sourceLastUpdated: "live",
        };
      case "terrainVariety":
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: "The height was measured. Reading hills and views from it is a rule of thumb.",
          sourceIds: ["usgs-epqs", "opentopodata"],
          sourceLastUpdated: "2024",
        };
      case "remoteness":
      case "amenities":
      case "commercialDemand":
      case "commercialDensity":
      case "landCost":
        return {
          evidenceKind: "proxy",
          evidenceLabel: "Estimate",
          evidenceExplanation:
            "A rough stand-in made from other live readings. Good for comparing places, but not a direct measure of what it's named for.",
          sourceIds: ["osm-overpass"],
          sourceLastUpdated: "live",
          proxyReason:
            "Score is a weighted blend of OSM amenity counts, distance, and land-cover signals; not a single authoritative measurement.",
        };
      default:
        return {
          evidenceKind: "derived_live",
          evidenceLabel: "Worked out from live data",
          evidenceExplanation: EVIDENCE_DERIVED_COMPUTED,
          sourceIds: [],
        };
    }
  }

  return {
    evidenceKind: "derived_live",
    evidenceLabel: "Worked out from live data",
    evidenceExplanation: "This factor is computed from the currently available geospatial inputs.",
    sourceIds: [],
  };
}

/** The factor's score, or null when the data it needs didn't come back. */
function runFactorScore(geodata: GeodataResult, factor: ScoringFactor): number | null {
  switch (factor.scoreFn) {
    case "distance":
      return scoreFromDistance(
        knownDistanceKm(geodata, factor.params.source as DistanceSource),
        Number(factor.params.idealKm),
        Number(factor.params.cutoffKm),
        (factor.params.direction as "near" | "far" | undefined) ?? "near",
      );
    case "elevation":
      return scoreTerrain(geodata.elevationMeters, String(factor.params.mode ?? "cooling"));
    case "climate":
      return scoreClimate(
        geodata.climate.averageTempC,
        geodata.climate.coolingDegreeDays,
        geodata.climate.precipitationMm,
        String(factor.params.mode ?? "cooling"),
      );
    case "landcover":
      return scoreLandCover(
        geodata.landClassification,
        String(factor.params.mode ?? "developed"),
      );
    case "custom":
      return scoreCustomMetric(
        geodata,
        String(factor.params.metric ?? ""),
        factor.params,
      );
    default:
      return null;
  }
}

function buildRecommendation(total: number, profile: MissionProfile) {
  return (
    profile.recommendationBands.find((band) => total >= band.min)?.text ??
    profile.recommendationBands[profile.recommendationBands.length - 1]?.text ??
    "Useful first-pass site candidate with more validation required."
  );
}

export function buildFactorScores(
  geodata: GeodataResult,
  profile: MissionProfile = DEFAULT_PROFILE,
): SiteFactorScore[] {
  return profile.factors.map((factor) => {
    const evidence = buildFactorEvidence(factor);

    return {
      key: factor.key,
      label: factor.label,
      score: runFactorScore(geodata, factor),
      weight: factor.weight,
      detail: buildFactorDetail(geodata, factor),
      ...evidence,
    };
  });
}

export function calculateProfileScore(
  geodata: GeodataResult,
  profile: MissionProfile,
): SiteScore {
  const factors = buildFactorScores(geodata, profile);
  // Profiles' weights don't always add up to 1 (hiking's add up to about 1.5),
  // so divide by their sum to keep the total on a 0 to 100 scale.
  const weightSum = factors.reduce((acc, factor) => acc + factor.weight, 0);
  const known = factors.filter((factor): factor is SiteFactorScore & { score: number } => factor.score !== null);
  const knownWeight = known.reduce((acc, factor) => acc + factor.weight, 0);
  const weighted = known.reduce((acc, factor) => acc + factor.score * factor.weight, 0);
  // The small allowance keeps 0.7 of 1 from failing on floating point.
  const enough = knownWeight > 0 && knownWeight / weightSum >= MIN_KNOWN_WEIGHT - 1e-9;
  const total = enough ? Math.max(0, Math.min(100, Math.round(weighted / knownWeight))) : null;

  return {
    total,
    recommendation:
      total === null
        ? `No score yet: only ${known.length} of ${factors.length} checks came back for this spot.`
        : buildRecommendation(total, profile),
    checksKnown: known.length,
    checksTotal: factors.length,
    factors,
    broadband: geodata.broadband
      ? {
          kind: geodata.broadband.kind,
          granularity: geodata.broadband.granularity,
          regionLabel: geodata.broadband.regionLabel,
          referenceYear: geodata.broadband.referenceYear,
          maxDownloadSpeed: geodata.broadband.maxDownloadSpeed,
          maxUploadSpeed: geodata.broadband.maxUploadSpeed,
          providerCount: geodata.broadband.providerCount,
          technologies: geodata.broadband.technologies,
          fixedBroadbandCoveragePercent: geodata.broadband.fixedBroadbandCoveragePercent,
          mobileBroadbandCoveragePercent: geodata.broadband.mobileBroadbandCoveragePercent,
          score:
            factors.find((factor) => factor.key === "broadbandConnectivity")?.score ?? null,
        }
      : null,
  };
}

/** "based on 5 of 8 checks", or null when every check came back or the count isn't known. */
export function describeScoreBasis(score: SiteScore | null): string | null {
  if (!score || score.total === null || !score.checksTotal || score.checksKnown === undefined) return null;
  return score.checksKnown < score.checksTotal
    ? `based on ${score.checksKnown} of ${score.checksTotal} checks`
    : null;
}

export function calculateSiteScore(geodata: GeodataResult): SiteScore {
  return calculateProfileScore(geodata, DEFAULT_PROFILE);
}

export function scoreFireRisk(geodata: GeodataResult): number {
  // Heat spots within ACTIVE_FIRE_RADIUS_KM only; one farther out doesn't lower the score.
  const { count } = countNearbyHeatSpots(geodata.hazards);
  const nearestKm = geodata.hazards.nearestFireKm;
  if (count === null) return 70;
  if (count === 0) return 95;
  let score = count >= 20 ? 20 : count >= 10 ? 35 : count >= 5 ? 50 : 65;
  if (nearestKm !== null && nearestKm < 5) score = Math.min(score, 25);
  return score;
}

export function scoreWeatherRisk(geodata: GeodataResult): number {
  const weatherSummary = geodata.climate.weatherRiskSummary?.toLowerCase() ?? "";
  const windSpeedKph = geodata.climate.windSpeedKph;

  if (weatherSummary.includes("extreme") || weatherSummary.includes("major")) {
    return 25;
  }
  if (
    weatherSummary.includes("warning") ||
    weatherSummary.includes("storm") ||
    weatherSummary.includes("red flag") ||
    weatherSummary.includes("severe")
  ) {
    return 40;
  }
  if (weatherSummary.includes("elevated") || weatherSummary.includes("watch")) {
    return 58;
  }

  if (windSpeedKph === null || windSpeedKph === undefined) {
    return 70;
  }
  if (windSpeedKph <= 20) {
    return 92;
  }
  if (windSpeedKph <= 40) {
    return 78;
  }
  if (windSpeedKph <= 70) {
    return 55;
  }
  return 30;
}

function getHazardTier(score: number): HazardRiskTier {
  if (score >= 75) return "low";
  if (score >= 55) return "moderate";
  if (score >= 35) return "elevated";
  return "critical";
}

export function buildHazardResilienceSummary(geodata: GeodataResult): HazardResilienceSummary {
  const domains: HazardDomainScore[] = [
    {
      domain: "seismic",
      label: "Seismic",
      score: scoreSeismicRisk(geodata),
      tier: getHazardTier(scoreSeismicRisk(geodata)),
      detail: geodata.seismicDesign?.pga != null
        ? `USGS PGA ${geodata.seismicDesign.pga.toFixed(2)}g`
        : "No seismic design data — US-only coverage",
      available: geodata.seismicDesign?.pga != null,
      coverage: "us_only",
    },
    {
      domain: "flood",
      label: "Flood",
      score: scoreFloodRisk(geodata),
      tier: getHazardTier(scoreFloodRisk(geodata)),
      detail:
        geodata.floodZone?.source === "fema" && geodata.floodZone.floodZone
          ? `FEMA zone ${geodata.floodZone.floodZone}${geodata.floodZone.label ? ` — ${geodata.floodZone.label}` : ""}`
          : `${describeFlood(geodata)}.`,
      available: geodata.sources.floodZone.status !== "unavailable",
      coverage: "us_only",
    },
    {
      domain: "fire",
      label: "Fire",
      score: scoreFireRisk(geodata),
      tier: getHazardTier(scoreFireRisk(geodata)),
      detail: describeHeatSpots(geodata.hazards, "km")?.sentence ?? "NASA FIRMS fire detections unavailable",
      available: geodata.hazards.activeFireCount7d !== null,
      coverage: "global",
    },
    {
      domain: "alerts",
      label: "Disaster alerts",
      score: scoreHazardAlerts(geodata.hazardAlerts),
      tier: getHazardTier(scoreHazardAlerts(geodata.hazardAlerts)),
      detail: geodata.hazardAlerts === null
        ? "GDACS global disaster alert feed unavailable"
        : nearbyDisasters(geodata.hazardAlerts).length === 0
          ? `No GDACS disaster alerts within ${NEARBY_DISASTER_KM} km`
          : `${nearbyDisasters(geodata.hazardAlerts).length} GDACS disaster alert${
              nearbyDisasters(geodata.hazardAlerts).length === 1 ? "" : "s"
            } within ${NEARBY_DISASTER_KM} km`,
      available: geodata.hazardAlerts !== null,
      coverage: "global",
    },
    {
      domain: "weather",
      label: "Weather",
      score: scoreWeatherRisk(geodata),
      tier: getHazardTier(scoreWeatherRisk(geodata)),
      detail: geodata.climate.weatherRiskSummary
        ? geodata.climate.weatherRiskSummary
        : geodata.climate.windSpeedKph !== null
          ? `Open-Meteo wind ${geodata.climate.windSpeedKph.toFixed(0)} km/h`
          : "Weather risk context unavailable",
      available:
        geodata.climate.weatherRiskSummary !== null || geodata.climate.windSpeedKph !== null,
      coverage: "global",
    },
    {
      domain: "air",
      label: "Air quality",
      score: scoreAirQualityContext(geodata),
      tier: getHazardTier(scoreAirQualityContext(geodata)),
      detail: geodata.airQuality
        ? `${geodata.airQuality.aqiCategory} — PM2.5 ${geodata.airQuality.pm25 ?? "--"} μg/m³`
        : geodata.climate.airQualityIndex !== null
          ? `Open-Meteo AQI ${geodata.climate.airQualityIndex}`
          : "Air quality data unavailable",
      available: geodata.airQuality !== null || geodata.climate.airQualityIndex !== null,
      coverage: "global",
    },
    {
      domain: "contamination",
      label: "Contamination",
      score: scoreContaminationRisk(geodata),
      tier: getHazardTier(scoreContaminationRisk(geodata)),
      detail: geodata.epaHazards === null
        ? "EPA contamination screening unavailable — US-only coverage"
        : `${
            geodata.epaHazards.source === "eea"
              ? `${geodata.epaHazards.superfundCount} registered industrial sites`
              : `${geodata.epaHazards.superfundCount} Superfund / ${geodata.epaHazards.triCount} TRI sites`
          }${geodata.epaHazards.nearestSuperfundDistanceKm !== null ? `; nearest ${geodata.epaHazards.nearestSuperfundDistanceKm.toFixed(1)} km` : ""}`,
      available: geodata.sources.epaHazards.status !== "unavailable",
      coverage: "us_only",
    },
  ];

  const weights: Record<string, number> = {
    seismic: 0.17,
    flood: 0.18,
    fire: 0.18,
    alerts: 0.12,
    weather: 0.13,
    air: 0.12,
    contamination: 0.10,
  };

  const compoundScore = Math.round(
    domains.reduce((acc, d) => acc + d.score * (weights[d.domain] ?? 0), 0),
  );

  const worstDomain = domains.reduce<HazardDomainScore | null>(
    (worst, d) => (worst === null || d.score < worst.score ? d : worst),
    null,
  );

  return {
    compoundScore,
    tier: getHazardTier(compoundScore),
    domains,
    worstDomain,
  };
}
