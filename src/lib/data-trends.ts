import { describeHeatSpots } from "@/lib/fire-detections";
import { buildSourceMeta } from "@/lib/source-metadata";
import { describeFlood, floodLevel } from "@/lib/flood-risk";
import { getNearestStreamGauge } from "@/lib/stream-gauges";
import { formatDistance, formatHeight, formatRain, formatTemp, formatWind, unitsFor, type UnitSystem } from "@/lib/units";
import { DataTrend, EPAHazardResult, GeodataResult } from "@/types";

function dominantLandCover(geodata: GeodataResult | null) {
  if (!geodata?.landClassification.length) {
    return null;
  }

  return [...geodata.landClassification].sort((a, b) => b.value - a.value)[0];
}

/** In the units of the place, or "Unavailable" when it wasn't measured. */
function reading(
  value: number | null,
  format: (value: number, units: UnitSystem) => string,
  units: UnitSystem,
  missing = "Unavailable",
) {
  return value === null ? missing : format(value, units);
}

/**
 * In Europe the same fields hold ordinary registered industrial sites, which
 * are not the US Superfund cleanup sites they would otherwise be called.
 */
export function describeIndustrialSites(
  hazards: EPAHazardResult | null,
  units: UnitSystem,
): { value: string; detail: string } {
  if (hazards === null) {
    return { value: "Unavailable", detail: "Contamination screening is not available for this point." };
  }
  const { superfundCount, triCount, nearestSuperfundName, nearestSuperfundDistanceKm } = hazards;
  const nearest = (label: string) =>
    `${label} ${nearestSuperfundName ?? "(no name listed)"} at ${reading(nearestSuperfundDistanceKm, formatDistance, units, "an unknown distance")}.`;
  const searched = formatDistance(50, units);

  if (hazards.source === "eea") {
    return {
      value: `${superfundCount} industrial site${superfundCount === 1 ? "" : "s"}`,
      detail:
        nearestSuperfundDistanceKm === null
          ? `No site on the European industrial register was returned within roughly ${searched}.`
          : `${nearest("Nearest registered industrial site")} Being registered doesn't mean it is contaminated.`,
    };
  }

  const triPart = `${triCount} ${triCount === 1 ? "facility that reports" : "facilities that report"} toxic releases (TRI)`;
  return {
    value: `${superfundCount} Superfund / ${triCount} TRI`,
    detail:
      nearestSuperfundDistanceKm !== null
        ? nearest("Nearest Superfund site")
        : triCount > 0
          ? `No Superfund site within roughly ${searched}, but ${triPart}.`
          : `No Superfund or TRI site was returned within roughly ${searched}.`,
  };
}

/** Income in the currency it was reported in: euros from Eurostat, dollars from the Census and World Bank. */
function formatIncome(value: number, provider: string) {
  return `${provider === "Eurostat" ? "€" : "$"}${value.toLocaleString("en-US")}`;
}

export function buildLocationTrends(geodata: GeodataResult | null): DataTrend[] {
  if (!geodata) {
    return [
      {
        id: "trend-pending",
        label: "Location context",
        value: "Loading geodata",
        detail:
          "GeoSight is still assembling terrain, access, climate and land-cover context for this place.",
        direction: "neutral",
        source: buildSourceMeta({
          id: "pending",
          label: "Location context",
          provider: "GeoSight",
          status: "derived",
          freshness: "Pending request",
          coverage: "Depends on active source pipelines",
          confidence: "Waiting for live source responses.",
          lastUpdated: null,
        }),
      },
    ];
  }

  const units = unitsFor(geodata.coordinates);
  const topLandCover = dominantLandCover(geodata);
  const waterDistance = geodata.nearestWaterBody.distanceKm;
  const roadDistance = geodata.nearestRoad.distanceKm;
  const powerDistance = geodata.nearestPower.distanceKm;
  const averageTemp = geodata.climate.averageTempC;
  const currentTemp = geodata.climate.currentTempC;
  const highTemp = geodata.climate.dailyHighTempC;
  const lowTemp = geodata.climate.dailyLowTempC;
  const windSpeed = geodata.climate.windSpeedKph;
  const airQualityIndex = geodata.climate.airQualityIndex;
  const demographics = geodata.demographics;
  const earthquakes = geodata.hazards.earthquakeCount30d;
  const strongestEarthquake = geodata.hazards.strongestEarthquakeMagnitude30d;
  const nearestEarthquake = geodata.hazards.nearestEarthquakeKm;
  const heatSpots = describeHeatSpots(geodata.hazards, units === "us" ? "mi" : "km");
  const amenities = geodata.amenities;
  const broadband = geodata.broadband;
  const floodZone = geodata.floodZone;
  const nearestGauge = getNearestStreamGauge(geodata);
  const airStation = geodata.airQuality;
  const epaHazards = geodata.epaHazards;
  const serviceCount =
    (amenities.schoolCount ?? 0) +
    (amenities.healthcareCount ?? 0) +
    (amenities.transitStopCount ?? 0);
  const activityCount =
    (amenities.commercialCount ?? 0) + (amenities.foodAndDrinkCount ?? 0);

  return [
    {
      id: "trend-terrain",
      label: "Terrain profile",
      value: reading(geodata.elevationMeters, formatHeight, units),
      detail:
        geodata.elevationMeters === null
          ? "Elevation data is not yet available for this point."
          : "Useful for quick reads on slope complexity, exposure, and broad site character.",
      direction:
        geodata.elevationMeters !== null && geodata.elevationMeters < 400 ? "positive" : "watch",
      source: geodata.sources.elevation,
      evidenceKind: "direct_live",
    },
    {
      id: "trend-water",
      label: "Water access",
      value: reading(waterDistance, formatDistance, units),
      detail: `Nearest mapped water feature: ${geodata.nearestWaterBody.name}.`,
      direction: waterDistance !== null && waterDistance < 2 ? "positive" : "neutral",
      source: geodata.sources.infrastructure,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-water-gauge",
      label: "Stream gauge",
      value:
        !nearestGauge
          ? "Unavailable"
          : nearestGauge.dischargeCfs === null
            ? nearestGauge.siteName
            : `${nearestGauge.dischargeCfs.toLocaleString()} cfs`,
      detail:
        !nearestGauge
          ? "No nearby live USGS discharge gauge was returned within the current search radius."
          : `${nearestGauge.siteName} is ${formatDistance(nearestGauge.distanceKm, units)} away${
              nearestGauge.drainageAreaSqMi === null
                ? "."
                : ` with ${nearestGauge.drainageAreaSqMi.toLocaleString()} sq mi drainage area.`
            }`,
      direction:
        nearestGauge !== null &&
        nearestGauge.dischargeCfs !== null &&
        nearestGauge.dischargeCfs >= 1_000
          ? "positive"
          : "neutral",
      source: geodata.sources.water,
      evidenceKind: "direct_live",
    },
    {
      id: "trend-access",
      label: "Road access",
      value: reading(roadDistance, formatDistance, units),
      detail: `Nearest mapped road corridor: ${geodata.nearestRoad.name}.`,
      direction: roadDistance !== null && roadDistance < 3 ? "positive" : "neutral",
      source: geodata.sources.infrastructure,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-climate",
      label: "Weather snapshot",
      value: currentTemp === null ? "Unavailable" : `${formatTemp(currentTemp, units)} now`,
      detail:
        averageTemp === null
          ? "Current and forecast weather details are unavailable."
          : `Daily mean ${formatTemp(averageTemp, units)}, range ${reading(lowTemp, formatTemp, units, "unknown")} to ${reading(
              highTemp,
              formatTemp,
              units,
              "unknown",
            )}, wind ${reading(windSpeed, formatWind, units, "unknown")}, rain or snow ${reading(
              geodata.climate.precipitationMm,
              formatRain,
              units,
              "unknown",
            )}.`,
      direction:
        currentTemp !== null && currentTemp >= 8 && currentTemp <= 24 ? "positive" : "neutral",
      source: geodata.sources.climate,
      evidenceKind: "direct_live" as const,
    },
    ...(geodata.climate.weatherRiskSummary
      ? [
          {
            id: "trend-weather-risk",
            label: "Weather risk",
            value: geodata.climate.weatherRiskSummary,
            detail:
              "Open-Meteo forecast risk summary built from current and short-range WMO weather codes.",
            direction: "watch" as const,
            source: geodata.sources.climate,
            evidenceKind: "derived_live" as const,
          },
        ]
      : []),
    {
      id: "trend-air",
      label: "Air quality",
      value:
        airStation
          ? airStation.aqiCategory
          : airQualityIndex === null
            ? "Unavailable"
            : `AQI ${airQualityIndex}`,
      detail:
        airStation
          ? `${airStation.stationName} reports PM2.5 ${airStation.pm25 ?? "--"} ug/m3 and PM10 ${airStation.pm10 ?? "--"} ug/m3.`
          : airQualityIndex === null
            ? "OpenAQ station and Open-Meteo AQI data are not available for this point."
            : "Current US AQI snapshot from Open-Meteo for the active point.",
      direction:
        airStation
          ? airStation.aqiCategory === "Good"
            ? "positive"
            : airStation.aqiCategory === "Moderate"
              ? "neutral"
              : "watch"
          : airQualityIndex === null
          ? "watch"
          : airQualityIndex <= 50
            ? "positive"
            : airQualityIndex <= 100
              ? "neutral"
              : "watch",
      source: airStation ? geodata.sources.airQuality : geodata.sources.climate,
      evidenceKind: "direct_live",
    },
    {
      id: "trend-broadband",
      label: "Broadband",
      value:
        broadband
          ? broadband.kind === "regional_household_baseline"
            ? `${broadband.fixedBroadbandCoveragePercent === null ? "--" : `${broadband.fixedBroadbandCoveragePercent.toFixed(1)}%`} fixed households`
            : `${broadband.providerCount} providers`
          : geodata.sources.broadband.status === "unavailable"
            ? "Unsupported"
            : "Unavailable",
      detail:
        broadband
          ? broadband.kind === "regional_household_baseline"
            ? `${broadband.regionLabel} country-level Eurostat baseline: ${
                broadband.fixedBroadbandCoveragePercent === null
                  ? "fixed broadband share unavailable"
                  : `${broadband.fixedBroadbandCoveragePercent.toFixed(1)}% fixed broadband`
              } / ${
                broadband.mobileBroadbandCoveragePercent === null
                  ? "mobile broadband share unavailable"
                  : `${broadband.mobileBroadbandCoveragePercent.toFixed(1)}% mobile broadband`
              } (${broadband.referenceYear ?? "latest available year"}).`
            : `Up to ${broadband.maxDownloadSpeed || "--"} Mbps down / ${broadband.maxUploadSpeed || "--"} Mbps up with ${broadband.technologies.join(", ") || "unclassified"} technologies.`
          : "FCC broadband availability was not returned for this point.",
      direction:
        broadband?.kind === "regional_household_baseline"
          ? (broadband.fixedBroadbandCoveragePercent ?? 0) >= 85
            ? "positive"
            : broadband
              ? "neutral"
              : "watch"
          : broadband && broadband.maxDownloadSpeed >= 300
            ? "positive"
            : broadband
              ? "neutral"
              : "watch",
      source: geodata.sources.broadband,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-flood",
      label: "Flood zone",
      value: floodZone?.source === "fema" ? floodZone.floodZone : "Unavailable",
      detail: `${describeFlood(geodata)}.`,
      direction:
        floodZone?.isSpecialFloodHazard
          ? "watch"
          : floodLevel(floodZone) === "low"
            ? "positive"
            : "neutral",
      source: geodata.sources.floodZone,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-contamination",
      label: "Contamination screening",
      ...describeIndustrialSites(epaHazards, units),
      direction:
        epaHazards?.source !== "eea" &&
        epaHazards?.nearestSuperfundDistanceKm !== null &&
        (epaHazards?.nearestSuperfundDistanceKm ?? Number.POSITIVE_INFINITY) <= 10
          ? "watch"
          : epaHazards && epaHazards.superfundCount === 0 && epaHazards.triCount === 0
            ? "positive"
            : "neutral",
      source: geodata.sources.epaHazards,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-land",
      label: "Dominant land cover",
      value: topLandCover ? topLandCover.label : "Unavailable",
      detail:
        topLandCover
          ? `${topLandCover.value}% of the current land-cover estimate is ${topLandCover.label.toLowerCase()}.`
          : "Land-cover classification has not been derived yet.",
      direction: topLandCover?.label.includes("Water") ? "watch" : "neutral",
      source: geodata.sources.landClassification,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-power",
      label: "Infrastructure",
      value: reading(powerDistance, formatDistance, units),
      detail: `Nearest mapped power infrastructure: ${geodata.nearestPower.name}.`,
      direction: powerDistance !== null && powerDistance < 5 ? "positive" : "neutral",
      source: geodata.sources.infrastructure,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-seismic",
      label: "Seismic activity",
      value: earthquakes === null ? "Unavailable" : `${earthquakes} events / 30d`,
      detail:
        earthquakes === null
          ? "Recent earthquake context is unavailable for this point."
          : earthquakes === 0
            ? `No mapped USGS earthquake events were recorded within ${formatDistance(250, units)} over the last 30 days.`
            : `Recent earthquakes within ${formatDistance(250, units)} over the last 30 days. Strongest event M${
                strongestEarthquake?.toFixed(1) ?? "?"
              }; nearest event ${reading(nearestEarthquake, formatDistance, units, "an unknown distance")} away.`,
      direction:
        strongestEarthquake !== null && strongestEarthquake >= 4.5
          ? "watch"
          : earthquakes !== null && earthquakes > 12
            ? "watch"
            : "neutral",
      source: geodata.sources.hazards,
      evidenceKind: "direct_live",
    },
    {
      id: "trend-fire",
      label: "Fire heat spots (5d)",
      value: heatSpots?.value ?? "Unavailable",
      detail: heatSpots?.sentence ?? "NASA FIRMS VIIRS fire detections are unavailable for this point.",
      direction: heatSpots !== null && heatSpots.count > 10 ? "watch" : "neutral",
      source: geodata.sources.hazardFire,
      evidenceKind: "direct_live",
    },
    {
      id: "trend-population",
      label:
        demographics.geographicGranularity === "country"
          ? "Country population"
          : demographics.geographicGranularity === "nuts2_region"
            ? "Regional population"
            : "County population",
      value:
        demographics.population === null
          ? "Unavailable"
          : demographics.population.toLocaleString(),
      detail:
        demographics.countyName === null
          ? "Demographic coverage is not available for this point yet."
          : demographics.geographicGranularity !== "county"
            ? `${demographics.countyName} population from ${
                geodata.sources.demographics.provider
              }${demographics.populationReferenceYear ? ` (${demographics.populationReferenceYear})` : ""}.`
            : `${demographics.countyName} population from ACS 5-year Census data.`,
      direction: demographics.population !== null ? "neutral" : "watch",
      source: geodata.sources.demographics,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-services",
      label: "Community services",
      value:
        amenities.schoolCount === null ? "Unavailable" : `${serviceCount} key services`,
      detail:
        amenities.schoolCount === null
          ? "Mapped school and healthcare coverage is unavailable for this point."
          : `${amenities.schoolCount} schools, ${amenities.healthcareCount} healthcare sites, ${
              amenities.transitStopCount
            } transit stops, and ${amenities.parkCount} parks in the active analysis area.`,
      direction:
        amenities.schoolCount !== null && serviceCount >= 8 ? "positive" : "neutral",
      source: geodata.sources.amenities,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-income",
      label:
        demographics.geographicGranularity !== "county"
          ? "Income context"
          : "Median income",
      value:
        demographics.medianHouseholdIncome === null
          ? "Unavailable"
          : formatIncome(demographics.medianHouseholdIncome, geodata.sources.demographics.provider),
      detail:
        demographics.geographicGranularity !== "county"
          ? `${demographics.incomeDefinition ?? "Country-level income context"}${
              demographics.incomeReferenceYear ? ` (${demographics.incomeReferenceYear})` : ""
            }.`
          : demographics.medianHomeValue === null
            ? "Household income is available, but housing value data is not."
            : `County median home value: $${demographics.medianHomeValue.toLocaleString()}.`,
      direction: demographics.medianHouseholdIncome !== null ? "neutral" : "watch",
      source: geodata.sources.demographics,
      evidenceKind: "derived_live",
    },
    {
      id: "trend-activity",
      label: "Mapped activity",
      value:
        amenities.commercialCount === null ? "Unavailable" : `${activityCount} venues`,
      detail:
        amenities.commercialCount === null
          ? "Mapped commercial and food activity is unavailable for this point."
          : `${amenities.commercialCount} commercial venues, ${
              amenities.foodAndDrinkCount
            } food/drink venues, and ${
              amenities.trailheadCount
            } trailheads or recreation access points in the active area.`,
      direction:
        amenities.commercialCount !== null && activityCount >= 12 ? "positive" : "neutral",
      source: geodata.sources.amenities,
      evidenceKind: "derived_live",
    },
  ];
}
