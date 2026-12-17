import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { getGeodataCache, setGeodataCache } from "@/lib/user-storage";
import { getClimateHistory } from "@/lib/climate-history";
import { getNearbyGroundwaterWells } from "@/lib/groundwater";
import { getAirQuality } from "@/lib/air-quality";
import { fetchCountyDemographics } from "@/lib/census";
import { getEPAHazards } from "@/lib/epa-envirofacts";
import { getEEAIndustrialFacilities } from "@/lib/eea-industrial";
import { fetchEurostatBroadbandBaseline } from "@/lib/eurostat";
import { getFloodZone } from "@/lib/fema-flood";
import { getFCCBroadband } from "@/lib/fcc-broadband";
import { toBoundingBox } from "@/lib/geospatial";
import { calculateDistanceKm } from "@/lib/nearby-places";
import { fetchClimateSnapshot } from "@/lib/open-meteo";
import {
  buildAmenitySignals,
  fetchNearbyInfrastructure,
  getElementCoordinates,
  OverpassElement,
} from "@/lib/overpass";
import { fetchGdacsAlertSummary } from "@/lib/gdacs";
import { fetchNwsAlerts } from "@/lib/noaa-nws";
import { fetchFireHazardSummary, isFireHazardConfigured } from "@/lib/nasa-firms";
import {
  applyRateLimit,
  createRateLimitResponse,
  getCoordinatesFromSearchParams,
  rateLimitHeaders,
} from "@/lib/request-guards";
import { fetchSchoolContext, summarizeSchoolContext } from "@/lib/schools";
import { getGlobalSeismicHazard, getSeismicDesignParams } from "@/lib/seismic-design";
import { getSeismicHazardCurves } from "@/lib/seismic-hazard-curves";
import { getSoilProfile, getSoilProfileExtended } from "@/lib/soil-profile";
import {
  resolveRegistryContextFromDemographics,
  resolveSourceRegistryContext,
} from "@/lib/source-registry";
import { buildRegistryAwareSourceMeta, downgradeEmptyLiveSources } from "@/lib/source-metadata";
import { sanitizeStreamGauges } from "@/lib/stream-gauges";
import { fetchEarthquakeSummary } from "@/lib/usgs-earthquakes";
import { fetchElevation } from "@/lib/usgs";
import { getNearbyStreamGauges } from "@/lib/water";
import { getSolarResource } from "@/lib/solar-resource";
import { getTerrainDerivatives } from "@/lib/terrain-derivatives";
import { getPopulationDensity } from "@/lib/population-density";
import { getGlobalLandCover } from "@/lib/land-cover";
import { getFloodHazard } from "@/lib/flood-hazard";
import { getDroughtIndices } from "@/lib/drought-indices";
import { getSeismicHazard } from "@/lib/seismic-hazard";
import { DatasetAttemptSummary, GeodataResult, SourceDomain } from "@/types";

// Simple tracker for recording provider call attempts and outcomes
class DatasetTracker {
  private attempts: DatasetAttemptSummary[] = [];

  track<T>(
    providerId: string,
    domain: SourceDomain,
    promise: Promise<PromiseSettledResult<T>>,
  ): Promise<PromiseSettledResult<T>> {
    const start = Date.now();
    return promise
      .then((result) => {
        const duration = Date.now() - start;
        if (result.status === "fulfilled") {
          this.attempts.push({
            providerId,
            domain,
            attempted: true,
            status: "success",
            durationMs: duration,
          });
        } else {
          this.attempts.push({
            providerId,
            domain,
            attempted: true,
            status: "error",
            durationMs: duration,
          });
        }
        return result;
      })
      .catch((error) => {
        const duration = Date.now() - start;
        const status = error?.message?.includes("timed out") ? "timeout" : "error";
        this.attempts.push({
          providerId,
          domain,
          attempted: true,
          status: status as "timeout" | "error",
          durationMs: duration,
        });
        throw error;
      });
  }

  skip(providerId: string, domain: SourceDomain, reason: "skipped_region" | "not_integrated"): void {
    this.attempts.push({
      providerId,
      domain,
      attempted: false,
      status: reason,
    });
  }

  getAttempts(): DatasetAttemptSummary[] {
    return this.attempts;
  }
}

const PROVIDER_TIMEOUTS = {
  infrastructure: 20_000,
  fire: 6_500,
  schools: 7_000,
  broadband: 6_500,
  flood: 12_000,
  water: 7_000,
  groundwater: 7_500,
  soil: 14_000,
  seismic: 7_000,
  climateHistory: 8_500,
  airQuality: 7_000,
  epaHazards: 7_000,
  gdacsAlerts: 8_500,
  solar: 20_000,
  terrainDerivatives: 15_000,
  populationDensity: 15_000,
  landCoverGlobal: 15_000,
  floodHazard: 15_000,
  droughtIndices: 15_000,
  seismicHazard: 15_000,
} as const;

function withSoftTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error(`[geodata] ${label} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  });
}

function isLikelyUsCoordinate(lat: number, lng: number) {
  return lat >= 18 && lat <= 72 && lng >= -180 && lng <= -64;
}

function isLikelyEuropeanCoordinate(lat: number, lng: number) {
  return lat >= 34 && lat <= 72 && lng >= -25 && lng <= 45;
}

function buildNearestFeature(
  center: { lat: number; lng: number },
  elements: OverpassElement[],
  fallbackName: string,
) {
  const nearest = elements
    .map((element) => {
      const coordinates = getElementCoordinates(element);
      if (!coordinates) {
        return null;
      }

      return {
        element,
        distanceKm: Number(calculateDistanceKm(center, coordinates).toFixed(1)),
      };
    })
    .filter(
      (candidate): candidate is { element: OverpassElement; distanceKm: number } =>
        candidate !== null,
    )
    .sort((a, b) => a.distanceKm - b.distanceKm)[0];

  return {
    name:
      nearest?.element.tags?.name ??
      nearest?.element.tags?.ref ??
      nearest?.element.tags?.highway ??
      nearest?.element.tags?.power ??
      fallbackName,
    distanceKm: nearest?.distanceKm ?? null,
  };
}

function buildLandCoverBuckets(elements: OverpassElement[]): GeodataResult["landClassification"] {
  const counts = {
    vegetation: 0,
    water: 0,
    urban: 0,
    barrenIndustrial: 0,
  };

  for (const element of elements) {
    const tags = element.tags ?? {};
    const natural = tags.natural ?? "";
    const landuse = tags.landuse ?? "";
    const leisure = tags.leisure ?? "";

    if (natural === "water" || tags.waterway || landuse === "reservoir" || landuse === "basin") {
      counts.water += 1;
      continue;
    }

    if (
      natural === "wood" ||
      natural === "scrub" ||
      natural === "wetland" ||
      natural === "grassland" ||
      natural === "heath" ||
      landuse === "forest" ||
      landuse === "meadow" ||
      landuse === "farmland" ||
      landuse === "orchard" ||
      landuse === "vineyard" ||
      leisure === "park"
    ) {
      counts.vegetation += 1;
      continue;
    }

    if (
      landuse === "residential" ||
      landuse === "commercial" ||
      landuse === "retail" ||
      landuse === "education" ||
      landuse === "railway"
    ) {
      counts.urban += 1;
      continue;
    }

    if (
      landuse === "industrial" ||
      landuse === "quarry" ||
      landuse === "construction" ||
      landuse === "brownfield" ||
      natural === "bare_rock" ||
      natural === "beach" ||
      natural === "sand"
    ) {
      counts.barrenIndustrial += 1;
    }
  }

  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (!total) {
    return [];
  }

  return [
    { label: "Vegetation", count: counts.vegetation, color: "#5be49b" },
    { label: "Water", count: counts.water, color: "#00e5ff" },
    { label: "Urban", count: counts.urban, color: "#a8b8c8" },
    { label: "Barren/Industrial", count: counts.barrenIndustrial, color: "#ffab00" },
  ]
    .filter((bucket) => bucket.count > 0)
    .map((bucket) => ({
      label: bucket.label,
      value: Math.round((bucket.count / total) * 100),
      confidence: Number(Math.min(0.92, 0.45 + bucket.count / total).toFixed(2)),
      color: bucket.color,
    }))
    .sort((a, b) => b.value - a.value);
}

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "geodata", {
    windowMs: 60_000,
    maxRequests: 24,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const coordinates = getCoordinatesFromSearchParams(request.nextUrl.searchParams);
  if (!coordinates) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  const { lat, lng } = coordinates;
  const includeAttempts = request.nextUrl.searchParams.get("include_attempts") === "true";
  const tracker = new DatasetTracker();

  // Check Redis cache first
  const cached = await getGeodataCache(lat, lng);
  if (cached) {
    return NextResponse.json(cached, {
      headers: {
        ...rateLimitHeaders(rateLimit),
        "X-Cache": "HIT",
      },
    });
  }

  const bbox = toBoundingBox({ lat, lng }, 8);
  const isUsPoint = isLikelyUsCoordinate(lat, lng);
  const fireHazardConfigured = isFireHazardConfigured();
  const broadbandPromise = isUsPoint
    ? withSoftTimeout(
        getFCCBroadband(lat, lng),
        PROVIDER_TIMEOUTS.broadband,
        "broadband",
      )
    : Promise.resolve(null);
  const floodZonePromise = withSoftTimeout(
    getFloodZone(lat, lng),
    PROVIDER_TIMEOUTS.flood,
    "flood zone",
  );
  const waterGaugePromise = isUsPoint
    ? withSoftTimeout(
        getNearbyStreamGauges(lat, lng),
        PROVIDER_TIMEOUTS.water,
        "stream gauges",
      )
    : Promise.resolve([]);
  const groundwaterPromise = isUsPoint
    ? withSoftTimeout(
        getNearbyGroundwaterWells({ lat, lng }),
        PROVIDER_TIMEOUTS.groundwater,
        "groundwater",
      )
    : Promise.resolve({ wells: [], nearestWell: null, wellCount: 0 });
  const soilProfilePromise = withSoftTimeout(
    getSoilProfile({ lat, lng }),
    PROVIDER_TIMEOUTS.soil,
    "soil profile",
  );
  const soilProfileExtendedPromise = withSoftTimeout(
    getSoilProfileExtended({ lat, lng }),
    PROVIDER_TIMEOUTS.soil,
    "soil profile extended",
  );
  const seismicDesignPromise = withSoftTimeout(
    isUsPoint
      ? getSeismicDesignParams({ lat, lng })
      : getGlobalSeismicHazard({ lat, lng }),
    PROVIDER_TIMEOUTS.seismic,
    "seismic design",
  );
  const seismicCurvesPromise = isUsPoint
    ? withSoftTimeout(getSeismicHazardCurves(lat, lng), 8_000, "seismic curves")
    : Promise.resolve(null);
  const isEuropeanPoint = !isUsPoint && isLikelyEuropeanCoordinate(lat, lng);
  const epaHazardPromise = isUsPoint
    ? withSoftTimeout(
        getEPAHazards(lat, lng),
        PROVIDER_TIMEOUTS.epaHazards,
        "epa hazards",
      )
    : isEuropeanPoint
      ? withSoftTimeout(
          getEEAIndustrialFacilities(lat, lng),
          PROVIDER_TIMEOUTS.epaHazards,
          "eea industrial facilities",
        )
      : Promise.resolve(null);
  const gdacsAlertPromise = withSoftTimeout(
    fetchGdacsAlertSummary({ lat, lng }),
    PROVIDER_TIMEOUTS.gdacsAlerts,
    "gdacs alerts",
  );
  const nwsAlertPromise = isUsPoint
    ? withSoftTimeout(fetchNwsAlerts(lat, lng), 6_000, "nws alerts")
    : Promise.resolve(null);
  const populationDensityPromise = withSoftTimeout(
    getPopulationDensity(lat, lng),
    PROVIDER_TIMEOUTS.populationDensity,
    "population density",
  );
  const landCoverGlobalPromise = withSoftTimeout(
    getGlobalLandCover(lat, lng),
    PROVIDER_TIMEOUTS.landCoverGlobal,
    "land cover",
  );
  const floodHazardPromise = withSoftTimeout(
    getFloodHazard(lat, lng),
    PROVIDER_TIMEOUTS.floodHazard,
    "flood hazard",
  );
  const droughtIndicesPromise = withSoftTimeout(
    getDroughtIndices(lat, lng),
    PROVIDER_TIMEOUTS.droughtIndices,
    "drought indices",
  );
  const seismicHazardPromise = withSoftTimeout(
    getSeismicHazard(lat, lng),
    PROVIDER_TIMEOUTS.seismicHazard,
    "seismic hazard",
  );

  const [
    elevationResult,
    infrastructureResult,
    climateResult,
    demographicsResult,
    hazardResult,
    fireHazardResult,
    schoolResult,
    broadbandResult,
    floodZoneResult,
    waterGaugeResult,
    groundwaterResult,
    soilProfileResult,
    soilProfileExtendedResult,
    seismicDesignResult,
    seismicCurvesResult,
    climateHistoryResult,
    airQualityResult,
    epaHazardResult,
    gdacsAlertResult,
    solarResourceResult,
    nwsAlertResult,
    terrainDerivativesResult,
    populationDensityResult,
    landCoverGlobalResult,
    floodHazardResult,
    droughtIndicesResult,
    seismicHazardResult,
  ] =
    await Promise.allSettled([
      fetchElevation({ lat, lng }),
      withSoftTimeout(
        fetchNearbyInfrastructure(bbox),
        PROVIDER_TIMEOUTS.infrastructure,
        "infrastructure",
      ),
      fetchClimateSnapshot({ lat, lng }),
      fetchCountyDemographics({ lat, lng }),
      fetchEarthquakeSummary({ lat, lng }),
      withSoftTimeout(
        fetchFireHazardSummary({ lat, lng }),
        PROVIDER_TIMEOUTS.fire,
        "fire hazard",
      ),
      withSoftTimeout(fetchSchoolContext({ lat, lng }), PROVIDER_TIMEOUTS.schools, "schools"),
      broadbandPromise,
      floodZonePromise,
      waterGaugePromise,
      groundwaterPromise,
      soilProfilePromise,
      soilProfileExtendedPromise,
      seismicDesignPromise,
      seismicCurvesPromise,
      withSoftTimeout(
        getClimateHistory({ lat, lng }),
        PROVIDER_TIMEOUTS.climateHistory,
        "climate history",
      ),
      withSoftTimeout(getAirQuality(lat, lng), PROVIDER_TIMEOUTS.airQuality, "air quality"),
      epaHazardPromise,
      gdacsAlertPromise,
      withSoftTimeout(getSolarResource({ lat, lng }), PROVIDER_TIMEOUTS.solar, "solar resource"),
      nwsAlertPromise,
      withSoftTimeout(
        getTerrainDerivatives({ lat, lng }),
        PROVIDER_TIMEOUTS.terrainDerivatives,
        "terrain derivatives",
      ),
      populationDensityPromise,
      landCoverGlobalPromise,
      floodHazardPromise,
      droughtIndicesPromise,
      seismicHazardPromise,
    ]);
  const responseHeaders = {
    "Cache-Control": "s-maxage=21600, stale-while-revalidate=43200",
    ...rateLimitHeaders(rateLimit),
    "X-Cache": "MISS",
  };
  const partial: Partial<GeodataResult> = {};

  try {
    if (infrastructureResult.status === "rejected") {
      console.warn(`[geodata] infrastructure (Overpass) failed: ${String(infrastructureResult.reason)}`);
    }
    const infrastructure =
      infrastructureResult.status === "fulfilled" ? infrastructureResult.value.elements ?? [] : [];
    const roads = infrastructure.filter((item) => item.tags?.highway);
    const power = infrastructure.filter((item) => item.tags?.power);
    const waterways = infrastructure.filter(
      (item) => item.tags?.waterway || item.tags?.natural === "water",
    );
    const amenitySignals = buildAmenitySignals(infrastructure);
    const now = new Date().toISOString();
    const demographicsForContext =
      demographicsResult.status === "fulfilled" && demographicsResult.value.stateCode
        ? demographicsResult.value
        : null;
    const washingtonSchoolsMatched =
      schoolResult.status === "fulfilled" &&
      schoolResult.value.coverageStatus === "state_accountability_supported";
    const registryContext = demographicsForContext
      ? resolveRegistryContextFromDemographics(demographicsForContext)
      : washingtonSchoolsMatched
        ? resolveSourceRegistryContext({ countryCode: "US", stateCode: "WA" })
        : resolveSourceRegistryContext({ countryCode: null, stateCode: null });
    const soilProfile =
      soilProfileResult.status === "fulfilled" ? soilProfileResult.value : null;
    const seismicDesign =
      seismicDesignResult.status === "fulfilled" ? seismicDesignResult.value : null;
    if (seismicDesign && seismicCurvesResult.status === "fulfilled" && seismicCurvesResult.value) {
      seismicDesign.hazardCurve = seismicCurvesResult.value;
    }
    if (demographicsResult.status === "rejected") {
      console.warn(
        "[geodata] demographics lookup failed:",
        demographicsResult.reason instanceof Error
          ? demographicsResult.reason.message
          : demographicsResult.reason,
      );
    }
    const effectiveDemographics =
      demographicsResult.status === "fulfilled"
        ? demographicsResult.value
        : {
            countyName: null,
            stateCode: null,
            population: null,
            medianHouseholdIncome: null,
            medianHomeValue: null,
            geographicGranularity: "country" as const,
            populationReferenceYear: null,
            incomeReferenceYear: null,
            incomeDefinition: null,
          };
    const climateHistory =
      climateHistoryResult.status === "fulfilled" ? climateHistoryResult.value : null;
    const eurostatBroadband =
      !isUsPoint &&
      registryContext.countryCode &&
      registryContext.scopes.includes("europe")
        ? await withSoftTimeout(
            fetchEurostatBroadbandBaseline(
              registryContext.countryCode,
              effectiveDemographics.countyName ?? registryContext.countryCode,
            ),
            PROVIDER_TIMEOUTS.broadband,
            "eurostat broadband",
          ).catch(() => null)
        : null;
    const broadbandData =
      isUsPoint && broadbandResult.status === "fulfilled"
        ? broadbandResult.value
        : eurostatBroadband;
    const streamGauges =
      isUsPoint && waterGaugeResult.status === "fulfilled"
        ? sanitizeStreamGauges(waterGaugeResult.value)
        : [];
    const hasSoilProfile =
      soilProfile !== null && Object.values(soilProfile).some((value) => value !== null);
    const hasSeismicDesign =
      seismicDesign !== null &&
      [seismicDesign.ss, seismicDesign.s1, seismicDesign.pga].some((value) => value !== null);
    const hasClimateHistory = climateHistory !== null && climateHistory.summaries.length > 0;

    const assembledData = {
      coordinates: { lat, lng },
      elevationMeters: elevationResult.status === "fulfilled" ? elevationResult.value : null,
      nearestWaterBody: buildNearestFeature({ lat, lng }, waterways, "Nearby mapped waterway"),
      nearestRoad: buildNearestFeature({ lat, lng }, roads, "Road network"),
      nearestPower: buildNearestFeature({ lat, lng }, power, "Transmission infrastructure"),
      climate:
        climateResult.status === "fulfilled"
          ? climateResult.value.climate
          : {
              currentTempC: null,
              averageTempC: null,
              dailyHighTempC: null,
              dailyLowTempC: null,
              coolingDegreeDays: null,
              precipitationMm: null,
              windSpeedKph: null,
              airQualityIndex: null,
              weatherRiskSummary: null,
            },
      weatherForecast:
        climateResult.status === "fulfilled" ? climateResult.value.forecast : [],
      hazards:
        hazardResult.status === "fulfilled"
          ? {
              ...hazardResult.value,
              activeFireCount7d:
                fireHazardResult.status === "fulfilled"
                  ? fireHazardResult.value.activeFireCount7d
                  : null,
              nearestFireKm:
                fireHazardResult.status === "fulfilled"
                  ? fireHazardResult.value.nearestFireKm
                  : null,
            }
          : {
              earthquakeCount30d: null,
              strongestEarthquakeMagnitude30d: null,
              nearestEarthquakeKm: null,
              activeFireCount7d:
                fireHazardResult.status === "fulfilled"
                  ? fireHazardResult.value.activeFireCount7d
                  : null,
              nearestFireKm:
                fireHazardResult.status === "fulfilled"
                  ? fireHazardResult.value.nearestFireKm
                  : null,
            },
      demographics: effectiveDemographics,
      amenities:
        infrastructureResult.status === "fulfilled"
          ? amenitySignals
          : {
              schoolCount: null,
              healthcareCount: null,
              foodAndDrinkCount: null,
              transitStopCount: null,
              parkCount: null,
              trailheadCount: null,
              commercialCount: null,
            },
      broadband: broadbandData,
      floodZone: floodZoneResult.status === "fulfilled" ? floodZoneResult.value : null,
      streamGauges,
      groundwater:
        groundwaterResult.status === "fulfilled"
          ? groundwaterResult.value
          : { wells: [], nearestWell: null, wellCount: 0 },
      soilProfile,
      seismicDesign,
      climateHistory,
      solarResource: solarResourceResult.status === "fulfilled" ? solarResourceResult.value : null,
      airQuality: airQualityResult.status === "fulfilled" ? airQualityResult.value : null,
      epaHazards: epaHazardResult.status === "fulfilled" ? epaHazardResult.value : null,
      hazardAlerts: gdacsAlertResult.status === "fulfilled" ? gdacsAlertResult.value : null,
      weatherAlerts: nwsAlertResult.status === "fulfilled" ? nwsAlertResult.value : null,
      schoolContext: (() => {
        const raw =
          schoolResult.status === "fulfilled"
            ? summarizeSchoolContext(schoolResult.value)
            : null;
        // For non-US locations, patch in OSM school count as a density proxy
        if (raw?.coverageStatus === "outside_us" && amenitySignals.schoolCount) {
          return { ...raw, nearbySchoolCount: amenitySignals.schoolCount };
        }
        return raw;
      })(),
      landClassification: buildLandCoverBuckets(infrastructure),
      populationDensity:
        populationDensityResult.status === "fulfilled" ? populationDensityResult.value : null,
      landCoverGlobal:
        landCoverGlobalResult.status === "fulfilled" ? landCoverGlobalResult.value : null,
      floodHazard:
        floodHazardResult.status === "fulfilled" ? floodHazardResult.value : null,
      droughtIndices:
        droughtIndicesResult.status === "fulfilled" ? droughtIndicesResult.value : null,
      seismicHazard:
        seismicHazardResult.status === "fulfilled" ? seismicHazardResult.value : null,
      soilProfileExtended:
        soilProfileExtendedResult.status === "fulfilled" ? soilProfileExtendedResult.value : null,
      terrainDerivatives:
        terrainDerivativesResult.status === "fulfilled" ? terrainDerivativesResult.value : null,
    } satisfies Omit<GeodataResult, "sources" | "sourceNotes">;

    Object.assign(partial, assembledData);

    const geodata: GeodataResult = {
      ...assembledData,
      sources: {
      elevation: buildRegistryAwareSourceMeta({
        id: "elevation",
        label: "Elevation",
        provider: isLikelyUsCoordinate(lat, lng) ? "USGS National Map EPQS" : "OpenTopoData SRTM",
        domain: "terrain",
        context: registryContext,
        status:
          elevationResult.status === "fulfilled" && elevationResult.value !== null
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "On-demand request",
        coverage: "US high-res via USGS EPQS; global fallback via OpenTopoData SRTM",
        confidence:
          elevationResult.status === "fulfilled" && elevationResult.value !== null
            ? isLikelyUsCoordinate(lat, lng)
              ? "Direct point elevation lookup with region-aware fallback."
              : "Direct point elevation lookup from the global SRTM fallback."
            : "No elevation response was returned for this point.",
      }),
      infrastructure: buildRegistryAwareSourceMeta({
        id: "infrastructure",
        label: "Infrastructure and access",
        provider: "OpenStreetMap via Overpass",
        domain: "nearby_places",
        context: registryContext,
        status: infrastructureResult.status === "fulfilled" ? "live" : "limited",
        lastUpdated: now,
        freshness: "Cached up to 6 hours",
        coverage: "Global, map completeness varies by region",
        confidence:
          infrastructure.length > 0
            ? "Direct mapped roads, power, waterways, and land-use features."
            : "Coverage depends on OpenStreetMap completeness near the selected point.",
      }),
      climate: buildRegistryAwareSourceMeta({
        id: "climate",
        label: "Weather and air quality",
        provider: "Open-Meteo",
        domain: "weather",
        context: registryContext,
        // Live only when both the weather reading and AQI came back.
        status:
          climateResult.status === "fulfilled" &&
          (climateResult.value.climate.currentTempC !== null || climateResult.value.climate.airQualityIndex !== null)
            ? climateResult.value.climate.airQualityIndex === null ||
              climateResult.value.climate.currentTempC === null
              ? "limited"
              : "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Cached up to 6 hours",
        coverage: "Global forecast coverage, AQI coverage varies",
        confidence:
          climateResult.status === "fulfilled"
            ? "Direct forecast and current-condition snapshot from Open-Meteo."
            : "Weather or AQI data could not be retrieved for this point.",
      }),
      hazards: buildRegistryAwareSourceMeta({
        id: "hazards",
        label: "Hazard context",
        provider: "USGS Earthquake Catalog",
        domain: "hazards",
        context: registryContext,
        status: hazardResult.status === "fulfilled" ? "live" : "limited",
        lastUpdated: now,
        freshness: "Cached up to 6 hours",
        coverage: "Global earthquakes plus first-pass fire and weather hazard context",
        confidence:
          hazardResult.status === "fulfilled"
            ? "Recent seismic activity is direct; fire detections and weather risk are first-pass signals, not a full hazard-risk model."
            : "No recent seismic context was returned for this point.",
      }),
      hazardFire: buildRegistryAwareSourceMeta({
        id: "hazard-fire",
        label: "Active fire detections",
        provider: "NASA FIRMS VIIRS SNPP",
        domain: "hazards",
        context: registryContext,
        status:
          !fireHazardConfigured
            ? "unavailable"
            : fireHazardResult.status === "fulfilled" &&
                fireHazardResult.value.activeFireCount7d !== null
              ? "live"
              : "limited",
        lastUpdated: now,
        freshness: "Cached up to 3 hours",
        coverage: "Global VIIRS satellite detections",
        accessType: "api",
        confidence:
          !fireHazardConfigured
            ? "NASA FIRMS needs an API map key before GeoSight can retrieve live fire detections."
            : fireHazardResult.status === "fulfilled" &&
                fireHazardResult.value.activeFireCount7d !== null
              ? "Near-real-time satellite detections within the active area."
              : "Fire detections could not be retrieved for this point.",
        note: !fireHazardConfigured
          ? "Set NASA_FIRMS_MAP_KEY to enable live global fire detections in the hazard stack."
          : undefined,
      }),
      demographics: buildRegistryAwareSourceMeta({
        id: "demographics",
        label: "Demographics",
        provider:
          registryContext.countryCode &&
          registryContext.countryCode !== "US" &&
          registryContext.scopes.includes("europe")
            ? "Eurostat"
            : registryContext.countryCode && registryContext.countryCode !== "US"
              ? "World Bank Open Data"
          : "FCC + US Census ACS 5-year",
        domain: "demographics",
        context: registryContext,
        status:
          demographicsResult.status === "fulfilled" &&
          demographicsResult.value.population !== null
            ? "live"
            : demographicsResult.status === "fulfilled"
              ? "limited"
              : "unavailable",
        lastUpdated: now,
        freshness:
          effectiveDemographics.geographicGranularity === "country" &&
          registryContext.scopes.includes("europe")
            ? "Official Eurostat annual/statistical releases"
            : "ACS 5-year estimates, cached 24 hours",
        coverage:
          registryContext.scopes.includes("europe")
            ? "US county-level via FCC + ACS; Europe country-level via Eurostat; World Bank fallback elsewhere"
            : "US county-level via FCC + ACS; national indicators via World Bank for non-US",
        confidence:
          demographicsResult.status === "fulfilled"
            ? effectiveDemographics.geographicGranularity === "country" &&
              registryContext.scopes.includes("europe")
              ? "European locations use Eurostat country-level population and median equivalised net income. This is official national context, not parcel or city-level demographics."
              : effectiveDemographics.geographicGranularity === "country"
                ? "Non-US locations use national-level fallback indicators rather than parcel or city-level demographics."
                : "US locations use county-level demographics from FCC + ACS."
            : "Demographic coverage is unavailable for this point.",
      }),
      amenities: buildRegistryAwareSourceMeta({
        id: "amenities",
        label: "Amenities and activity",
        provider: "OpenStreetMap via Overpass",
        domain: "nearby_places",
        context: registryContext,
        status: infrastructureResult.status === "fulfilled" ? "live" : "limited",
        lastUpdated: now,
        freshness: "Cached up to 6 hours",
        coverage: "Global, depends on local OpenStreetMap completeness",
        confidence:
          infrastructureResult.status === "fulfilled"
            ? "Counts are based on mapped schools, healthcare, transit, parks, trailheads, and commercial POIs within the active analysis box."
            : "Amenity counts could not be derived from the current Overpass response.",
      }),
      school:
        schoolResult.status === "fulfilled"
          ? buildRegistryAwareSourceMeta({
              id: "school",
              label: "School context",
              provider:
                schoolResult.value.coverageStatus === "state_accountability_supported"
                  ? "NCES + Washington OSPI + GeoSight"
                  : "NCES + GeoSight",
              domain: "schools",
              context: registryContext,
              status:
                schoolResult.value.score === null
                  ? schoolResult.value.coverageStatus === "outside_us"
                    ? "unavailable"
                    : "limited"
                  : schoolResult.value.coverageStatus === "state_accountability_supported"
                    ? "live"
                    : "derived",
              lastUpdated:
                schoolResult.value.sources.stateAccountability.lastUpdated ??
                schoolResult.value.sources.baseline.lastUpdated ??
                now,
              freshness:
                schoolResult.value.coverageStatus === "state_accountability_supported"
                  ? "Mixed live baseline + 2023-24 Washington accountability"
                  : "2024-25 NCES baseline plus GeoSight normalization",
              coverage:
                schoolResult.value.coverageStatus === "outside_us"
                  ? "US public K-12 only"
                  : schoolResult.value.coverageStatus === "state_accountability_supported"
                    ? "US baseline with Washington official accountability"
                    : "US public K-12 only; Washington official data when available",
              confidence: schoolResult.value.explanation,
            })
          : buildRegistryAwareSourceMeta({
              id: "school",
              label: "School context",
              provider: "NCES + GeoSight",
              domain: "schools",
              context: registryContext,
              status: "limited",
              lastUpdated: now,
              freshness: "On-demand request",
              coverage: "US public K-12 only",
              confidence: "School context could not be assembled for this point.",
            }),
      landClassification: buildRegistryAwareSourceMeta({
        id: "land-classification",
        label: "Land cover estimate",
        provider: "Derived from OpenStreetMap land-use and natural features",
        domain: "imagery",
        context: registryContext,
        status: infrastructure.length > 0 ? "derived" : "limited",
        accessType: "derived",
        lastUpdated: now,
        freshness: "Derived from the current Overpass fetch",
        coverage: "Global where OSM land-use tagging exists",
        confidence:
          infrastructure.length > 0
            ? "Approximate land-cover mix inferred from mapped land-use and natural tags."
            : "No mapped land-use context was available to derive land-cover buckets.",
      }),
      broadband: buildRegistryAwareSourceMeta({
        id: "broadband",
        label: "Broadband availability",
        provider:
          broadbandData?.kind === "regional_household_baseline"
            ? "Eurostat"
            : "FCC Broadband Map",
        domain: "broadband",
        context: registryContext,
        status:
          broadbandData
            ? "live"
            : !isUsPoint && registryContext.scopes.includes("europe")
              ? "limited"
              : !isUsPoint
                ? "unavailable"
                : "limited",
        lastUpdated: now,
        freshness:
          broadbandData?.kind === "regional_household_baseline"
            ? "Official annual Eurostat household survey releases"
            : "Cached up to 24 hours",
        coverage:
          broadbandData?.kind === "regional_household_baseline"
            ? "Europe country-level household broadband baseline"
            : "United States address-level availability",
        confidence:
          broadbandData?.kind === "regional_household_baseline"
            ? "Eurostat provides country-level household fixed and mobile broadband percentages. This is a regional baseline, not a point-specific service lookup."
            : !isUsPoint
              ? "Point-specific broadband availability is not yet supported for this region."
              : broadbandResult.status === "fulfilled" && broadbandResult.value
                ? "Direct provider availability summary from the FCC Broadband Map."
                : "Broadband availability could not be confirmed for this point from the FCC public endpoint.",
        note:
          broadbandData?.kind === "regional_household_baseline"
            ? `${broadbandData.regionLabel} uses Eurostat household broadband percentages from ${broadbandData.referenceYear ?? "the latest available year"}, so treat this as national connectivity context rather than exact service at the selected point.`
            : undefined,
      }),
      floodZone: buildRegistryAwareSourceMeta({
        id: "flood-zone",
        label:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value?.source === "glofas"
            ? "River discharge forecast"
            : "Flood zone",
        provider:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value?.source === "glofas"
            ? "GloFAS via Open-Meteo"
            : "FEMA NFHL",
        domain: "hazards",
        context: registryContext,
        // In the US a GloFAS fallback means FEMA returned nothing, so the
        // flood-zone row itself is limited even though the forecast is live.
        status:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value
            ? floodZoneResult.value.source === "glofas" && registryContext.countryCode === "US"
              ? "limited"
              : "live"
            : "limited",
        note:
          floodZoneResult.status === "fulfilled" &&
          floodZoneResult.value?.source === "glofas" &&
          registryContext.countryCode === "US"
            ? "FEMA did not return a flood-zone designation here. The river discharge forecast below is not a flood zone."
            : undefined,
        lastUpdated: now,
        freshness:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value?.source === "glofas"
            ? "7-day ensemble forecast — refreshed every 6 hours"
            : "Cached up to 24 hours",
        coverage:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value?.source === "glofas"
            ? "Global (~10 km resolution, river channels only)"
            : "United States only",
        confidence:
          floodZoneResult.status === "fulfilled" && floodZoneResult.value?.source === "glofas"
            ? "GloFAS river-discharge forecast — hydrological context only, not a regulatory flood zone. Meaningful near rivers; may be zero in areas without modelled channels."
            : floodZoneResult.status === "fulfilled" && floodZoneResult.value
              ? "Direct FEMA flood-zone designation at or immediately around the selected point."
              : "FEMA did not return a flood-zone designation for this point.",
      }),
      water: buildRegistryAwareSourceMeta({
        id: "water-gauges",
        label: "Stream gauges",
        provider: "USGS Water Services",
        domain: "hydrology",
        context: registryContext,
        status:
          !isUsPoint
            ? "unavailable"
            : waterGaugeResult.status === "fulfilled" && waterGaugeResult.value.length > 0
              ? "live"
              : "limited",
        lastUpdated: now,
        freshness: "Cached up to 15 minutes for discharge and 30 minutes for gauge metadata",
        coverage: "United States stream gauge network",
        confidence:
          !isUsPoint
            ? "USGS Water Services is currently only used for US gauges."
            : waterGaugeResult.status === "fulfilled" && waterGaugeResult.value.length > 0
              ? "Direct live discharge readings from nearby active USGS stream gauges."
              : "No nearby active USGS discharge gauges were returned within the current search radius.",
      }),
      groundwater: buildRegistryAwareSourceMeta({
        id: "groundwater",
        label: "Groundwater levels",
        provider: "USGS Groundwater Levels",
        domain: "hydrology",
        context: registryContext,
        status:
          !isUsPoint
            ? "unavailable"
            : groundwaterResult.status === "fulfilled" && groundwaterResult.value.wellCount > 0
              ? "live"
              : "limited",
        lastUpdated: now,
        freshness: "Live field measurements within the last 30 days",
        coverage: "United States groundwater monitoring wells",
        confidence:
          !isUsPoint
            ? "USGS groundwater monitoring coverage is currently US-only."
            : groundwaterResult.status === "fulfilled" && groundwaterResult.value.wellCount > 0
              ? "Direct groundwater level readings from nearby USGS monitoring wells."
              : "No nearby active groundwater monitoring well with recent readings was found in the current search box.",
      }),
      soilProfile: buildRegistryAwareSourceMeta({
        id: "soil-profile",
        label: "Soil profile",
        provider: isUsPoint ? "NRCS Soil Data Access (SSURGO)" : "SoilGrids (ISRIC)",
        domain: "terrain",
        context: registryContext,
        status: hasSoilProfile ? "live" : "limited",
        lastUpdated: now,
        freshness: isUsPoint ? "Cached up to 24 hours" : "250m global rasters — cached 7 days",
        coverage: isUsPoint ? "United States mapped soil survey areas" : "Global (250 m resolution)",
        confidence: hasSoilProfile
          ? isUsPoint
            ? "Direct mapped soil-survey attributes for the intersecting map unit."
            : "Texture, drainage, and hydrologic group derived from SoilGrids clay/silt/sand means at 0-30 cm. Depth to water table and K factor are US-only."
          : isUsPoint
            ? "No mapped SSURGO soil profile was returned for this point."
            : "SoilGrids returned no data for this coordinate.",
      }),
      soilProfileExtended: buildRegistryAwareSourceMeta({
        id: "soil-profile-extended",
        label: "Extended soil properties",
        provider: "SoilGrids (ISRIC)",
        domain: "soil",
        context: registryContext,
        status:
          soilProfileExtendedResult.status === "fulfilled" && soilProfileExtendedResult.value
            ? Object.values(soilProfileExtendedResult.value).some((v) => v !== null)
              ? "live"
              : "limited"
            : "unavailable",
        lastUpdated: now,
        freshness: "Global 250m rasters — cached 7 days",
        coverage: "Global (250 m resolution)",
        confidence:
          soilProfileExtendedResult.status === "fulfilled" && soilProfileExtendedResult.value
            ? Object.values(soilProfileExtendedResult.value).some((v) => v !== null)
              ? "SoilGrids extended properties: organic carbon, nitrogen, pH, CEC, bulk density, coarse fragments at 0-30 cm mean depth."
              : "SoilGrids did not return extended properties for this coordinate."
            : "Extended soil properties could not be retrieved for this point.",
      }),
      seismicDesign: buildRegistryAwareSourceMeta({
        id: "seismic-design",
        label: "Seismic design parameters",
        provider: "USGS Seismic Design Maps",
        domain: "hazards",
        context: registryContext,
        status: !isUsPoint ? "limited" : hasSeismicDesign ? "live" : "limited",
        lastUpdated: now,
        freshness: "ASCE 7-22 reference values",
        coverage: "United States design-map coverage",
        confidence:
          !isUsPoint
            ? "USGS ASCE 7-22 design-map coverage is US-only. Seismic context for this location is derived from the USGS earthquake catalog (recent seismicity, 30-day window)."
            : hasSeismicDesign
              ? "Direct site-specific seismic design parameters from the USGS design-maps service."
              : "USGS design-map parameters were unavailable for this point.",
      }),
      climateHistory: buildRegistryAwareSourceMeta({
        id: "climate-history",
        label: "Historical climate trends",
        provider: "Open-Meteo Historical Archive",
        domain: "weather",
        context: registryContext,
        status: hasClimateHistory ? "live" : "limited",
        lastUpdated: now,
        freshness: "Archived daily records through the previous calendar year",
        coverage: "Global historical weather archive",
        confidence:
          hasClimateHistory
            ? "Derived yearly trend summaries from archived daily Open-Meteo records."
            : "Historical climate summaries could not be assembled for this point.",
      }),
      solarResource: buildRegistryAwareSourceMeta({
        id: "solar-resource",
        label: "Solar irradiance",
        provider: "NASA POWER",
        domain: "weather",
        context: registryContext,
        status:
          solarResourceResult.status === "fulfilled" &&
          solarResourceResult.value.annualGhiKwhM2Day !== null
            ? "live"
            : "limited",
        lastUpdated: now,
        freshness: "22-year climatological averages (2001–2022), cached 7 days",
        coverage: "Global — NASA satellite-derived surface irradiance",
        confidence:
          solarResourceResult.status === "fulfilled" &&
          solarResourceResult.value.annualGhiKwhM2Day !== null
            ? "NASA POWER provides satellite-derived climatological GHI and clearness index. Values are multi-year averages, not real-time readings."
            : "Solar resource data could not be retrieved for this point.",
      }),
      airQuality: buildRegistryAwareSourceMeta({
        id: "air-quality",
        label: "Air quality stations",
        provider: "OpenAQ",
        domain: "environmental",
        context: registryContext,
        status:
          airQualityResult.status === "fulfilled" && airQualityResult.value
            ? "live"
            : "limited",
        lastUpdated: now,
        freshness: "Cached up to 30 minutes",
        coverage: "Global where OpenAQ stations exist",
        confidence:
          airQualityResult.status === "fulfilled" && airQualityResult.value
            ? "Direct fine-particle readings from the nearest OpenAQ monitoring station."
            : "No nearby OpenAQ PM2.5 or PM10 station reading was available within the supported search radius.",
      }),
      epaHazards: buildRegistryAwareSourceMeta({
        id: "epa-hazards",
        label: "Contamination screening",
        provider: isUsPoint
          ? "EPA Envirofacts"
          : isEuropeanPoint
            ? "EEA E-PRTR"
            : "EPA Envirofacts",
        domain: "environmental",
        context: registryContext,
        status:
          isUsPoint || isEuropeanPoint
            ? epaHazardResult.status === "fulfilled" && epaHazardResult.value !== null
              ? "live"
              : "limited"
            : "unavailable",
        lastUpdated: now,
        freshness: isUsPoint ? "Cached up to 12 hours" : "Cached up to 24 hours",
        coverage: isUsPoint
          ? "United States only"
          : isEuropeanPoint
            ? "EU/EEA member states (E-PRTR industrial facility registry)"
            : "United States only",
        confidence: isUsPoint
          ? epaHazardResult.status === "fulfilled"
            ? "Nearby Superfund and TRI counts are screened from EPA public datasets, then distance-filtered around the selected point."
            : "EPA contamination-screening results could not be assembled for this point."
          : isEuropeanPoint
            ? epaHazardResult.status === "fulfilled" && epaHazardResult.value !== null
              ? "EEA E-PRTR industrial facility registry screened within the active bounding box. Counts reflect registered polluting facilities — not a remediation status indicator."
              : "EEA E-PRTR facility data could not be retrieved for this point."
            : "Contamination screening is currently only available for US (EPA) and European (EEA E-PRTR) locations.",
        note: !isUsPoint && !isEuropeanPoint
          ? "EPA contamination screening is US-only. EEA E-PRTR covers EU/EEA member states. No equivalent dataset is wired for this region yet."
          : undefined,
      }),
      hazardAlerts: buildRegistryAwareSourceMeta({
        id: "hazard-alerts",
        label: "Global disaster alerts",
        provider: "GDACS",
        domain: "hazards",
        context: registryContext,
        status:
          gdacsAlertResult.status === "fulfilled" && gdacsAlertResult.value
            ? "live"
            : "limited",
        lastUpdated: now,
        freshness: "Live feed cached up to 15 minutes",
        coverage: "Global active disaster notifications",
        accessType: "api",
        confidence:
          gdacsAlertResult.status === "fulfilled" && gdacsAlertResult.value
            ? gdacsAlertResult.value.elevatedCurrentAlerts > 0
              ? "GDACS is a global alerting feed for major disaster notifications. It complements local hazard layers but does not model parcel-level impact."
              : "GDACS returned current global alerts, but no Orange or Red escalation is active in the latest feed."
            : "GDACS alert feed could not be retrieved for this point right now.",
        note:
          "GDACS provides broad global disaster notifications for earthquakes, floods, volcanoes, drought, tropical cyclones, and related events.",
      }),
      weatherAlerts: buildRegistryAwareSourceMeta({
        id: "weather-alerts",
        label: "US weather alerts",
        provider: "NOAA National Weather Service",
        domain: "weather",
        context: registryContext,
        status: isUsPoint
          ? nwsAlertResult.status === "fulfilled" && nwsAlertResult.value
            ? "live"
            : "limited"
          : "unavailable",
        lastUpdated: now,
        freshness: "Live NWS alerts cached 5 minutes",
        coverage: isUsPoint ? "United States" : "US only — not available for this location",
        accessType: "api",
        confidence: isUsPoint
          ? "Official NOAA NWS active watches, warnings, and advisories for the point's forecast zone."
          : "NWS weather alerts are only available for US coordinates.",
        note: isUsPoint
          ? undefined
          : "NOAA NWS coverage is limited to US forecast zones.",
      }),
      populationDensity: buildRegistryAwareSourceMeta({
        id: "worldpop",
        label: "Population density",
        provider: "WorldPop Global Population (100m resolution)",
        domain: "population",
        context: registryContext,
        status:
          populationDensityResult.status === "fulfilled" && populationDensityResult.value
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Annual WorldPop data grid (2020 reference year)",
        coverage: "Global 100m resolution population density grids",
        confidence:
          populationDensityResult.status === "fulfilled" && populationDensityResult.value
            ? "Direct population density from WorldPop global gridded estimates."
            : "Population density data could not be retrieved for this location.",
      }),
      landCoverGlobal: buildRegistryAwareSourceMeta({
        id: "esa-cci-landcover",
        label: "Global land cover",
        provider: "ESA CCI Land Cover (300m resolution)",
        domain: "land_cover",
        context: registryContext,
        status:
          landCoverGlobalResult.status === "fulfilled" && landCoverGlobalResult.value
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Annual ESA CCI satellite-derived classification (2020 reference year)",
        coverage: "Global 300m resolution land cover grids",
        confidence:
          landCoverGlobalResult.status === "fulfilled" && landCoverGlobalResult.value
            ? "ESA CCI authoritative satellite-derived land cover classification using UN-LCCS scheme."
            : "Land cover data could not be retrieved for this location.",
      }),
      floodHazard: buildRegistryAwareSourceMeta({
        id: "gfms",
        label: "Global flood hazard",
        provider: "Global Flood Monitoring System (1km resolution)",
        domain: "hazards",
        context: registryContext,
        status:
          floodHazardResult.status === "fulfilled" && floodHazardResult.value
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Near real-time flood probability from satellite rainfall and hydrologic modeling",
        coverage: "Global 1km resolution probabilistic flood hazard maps",
        confidence:
          floodHazardResult.status === "fulfilled" && floodHazardResult.value
            ? "Flood probability and return period from GFMS satellite-derived rainfall and global hydrologic model."
            : "Flood hazard data could not be retrieved for this location.",
      }),
      droughtIndices: buildRegistryAwareSourceMeta({
        id: "chirps-spi",
        label: "Drought indices",
        provider: "CHIRPS Precipitation + SPI (5km resolution)",
        domain: "hazards",
        context: registryContext,
        status:
          droughtIndicesResult.status === "fulfilled" && droughtIndicesResult.value
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Monthly CHIRPS rainfall and computed Standard Precipitation Index (2024 reference)",
        coverage: "Global 5km resolution rainfall and drought indices",
        confidence:
          droughtIndicesResult.status === "fulfilled" && droughtIndicesResult.value
            ? "CHIRPS rainfall with 3-month and 12-month SPI for drought assessment; interpretation requires agronomic context."
            : "Drought indices could not be retrieved for this location.",
      }),
      seismicHazard: buildRegistryAwareSourceMeta({
        id: "gem-shakemap",
        label: "Seismic probabilistic hazard",
        provider: "GEM OpenQuake (1km resolution, 475-year return period)",
        domain: "hazards",
        context: registryContext,
        status:
          seismicHazardResult.status === "fulfilled" && seismicHazardResult.value
            ? "live"
            : "unavailable",
        lastUpdated: now,
        freshness: "Global Earthquake Model probabilistic seismic hazard maps (2023 reference year)",
        coverage: "Global 1km resolution PGA and spectral acceleration maps",
        confidence:
          seismicHazardResult.status === "fulfilled" && seismicHazardResult.value
            ? "GEM OpenQuake peak ground acceleration (g) and spectral acceleration from probabilistic seismic hazard model."
            : "Seismic hazard data could not be retrieved for this location.",
      }),
      terrainDerivatives: buildRegistryAwareSourceMeta({
        id: "terrain-derivatives",
        label: "Terrain derivatives",
        provider: "DEM-derived (slope, aspect, TRI)",
        domain: "terrain",
        context: registryContext,
        status:
          terrainDerivativesResult.status === "fulfilled" && terrainDerivativesResult.value
            ? "derived"
            : "limited",
        lastUpdated: now,
        freshness: "Computed on-demand from base elevation (USGS/OpenTopoData)",
        coverage: "Global (where elevation is available)",
        confidence:
          terrainDerivativesResult.status === "fulfilled" && terrainDerivativesResult.value
            ? "Computed from 3x3 DEM grid using Horn's method for slope & aspect, mean-absolute-difference for TRI."
            : "Terrain derivatives could not be computed for this location.",
      }),
    },
      sourceNotes: [
      "Elevation via USGS EPQS in the US, with OpenTopoData SRTM fallback for global coverage.",
      "Overpass OSM features for roads, power lines, waterways, amenities, and land-use context.",
      "Open-Meteo current weather, forecast, and air-quality snapshots.",
      "USGS earthquake event feed summarized within 250 km over the last 30 days.",
      "USGS groundwater well readings summarized from recent field measurements where nearby monitoring wells are available.",
      fireHazardConfigured
        ? "NASA FIRMS VIIRS fire detections summarized within the active region."
        : "NASA FIRMS fire detections are available when NASA_FIRMS_MAP_KEY is configured.",
      registryContext.scopes.includes("europe")
        ? "FCC + ACS support US county demographics, while Eurostat provides Europe country-level population and median income baselines."
        : "FCC county lookup with ACS 5-year Census demographics, with World Bank national indicators for non-US locations.",
      broadbandData?.kind === "regional_household_baseline"
        ? `Eurostat household fixed/mobile broadband percentages provide a ${broadbandData.regionLabel} country-level connectivity baseline for ${broadbandData.referenceYear ?? "the latest available year"}.`
        : null,
      "NCES nearby public-school baseline with Washington OSPI official accountability when matched; OSM school count provides density context for non-US locations.",
      "NRCS Soil Data Access provides mapped soil drainage, water-table, bedrock, and texture context for US points; SoilGrids (ISRIC) provides global soil texture and drainage at 250 m resolution.",
      "USGS seismic design maps provide ASCE 7-22 ground-shaking parameters for US points; USGS global earthquake catalog provides recent seismicity context globally.",
      "Open-Meteo historical archive powers the 2015-2024 climate trend summaries.",
      "GDACS global disaster notifications provide broad alert context for major current events.",
      isUsPoint
        ? "EPA Envirofacts (CERCLIS Superfund + TRI facilities) provides contamination screening for US points."
        : isEuropeanPoint
          ? "EEA E-PRTR industrial facility registry provides contamination context for EU/EEA member state locations."
          : null,
      !isUsPoint
        ? registryContext.scopes.includes("europe")
          ? "Europe uses Eurostat for broadband baselines, EEA E-PRTR for contamination, and SoilGrids (ISRIC) + GloFAS for soil and flood context. USGS Water Services, groundwater wells, and seismic design maps remain US-only."
          : "Broadband point lookups, USGS Water Services, groundwater wells, and seismic design maps are currently US-only. Soil data is global via SoilGrids (ISRIC); flood context is global via GloFAS (Open-Meteo)."
        : null,
      ].filter((note): note is string => typeof note === "string" && note.trim().length > 0),
    };

    downgradeEmptyLiveSources(geodata, {
      elevation: geodata.elevationMeters,
      floodZone: geodata.floodZone,
      water: geodata.streamGauges,
      groundwater: geodata.groundwater?.wells,
      soilProfile: geodata.soilProfile,
      soilProfileExtended: geodata.soilProfileExtended,
      seismicDesign: geodata.seismicDesign,
      climateHistory: geodata.climateHistory?.summaries,
      solarResource: geodata.solarResource?.annualGhiKwhM2Day,
      airQuality: geodata.airQuality,
      epaHazards: geodata.epaHazards,
      populationDensity: geodata.populationDensity,
      landCoverGlobal: geodata.landCoverGlobal,
      floodHazard: geodata.floodHazard,
      droughtIndices: geodata.droughtIndices,
      seismicHazard: geodata.seismicHazard,
      terrainDerivatives: geodata.terrainDerivatives,
    });

    // Cache the assembled result (fire-and-forget)
    setGeodataCache(lat, lng, geodata);

    // Optionally include dataset attempt tracking in response
    const response = includeAttempts ? { ...geodata, datasetAttempts: tracker.getAttempts() } : geodata;

    return NextResponse.json(response, {
      headers: responseHeaders,
    });
  } catch (error) {
    // Capture error to Sentry with regional context
    Sentry.captureException(error, {
      tags: {
        route: "geodata",
        region: "unknown",
        hasPartialData: Object.keys(partial || {}).length > 0,
      },
      extra: {
        lat,
        lng,
        attempts: tracker.getAttempts().length,
        errorMessage: error instanceof Error ? error.message : String(error),
      },
    });

    return NextResponse.json(
      {
        error: "Data assembly failed",
        retryable: true,
        partial,
      },
      {
        status: 500,
        headers: responseHeaders,
      },
    );
  }
}
