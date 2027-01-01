import { EXTERNAL_TIMEOUTS, fetchWithTimeout } from "@/lib/network";
import { calculateDistanceKm } from "@/lib/nearby-places";
import { Coordinates } from "@/types";
import { isInUsTerritory } from "@/lib/us-territory";
import { parseUsgsNumber, USGS_WATER_API, usgsWaterHeaders } from "@/lib/usgs-water-api";

export interface GroundwaterWell {
  siteNumber: string;
  siteName: string;
  lat: number;
  lng: number;
  distanceKm: number;
  wellDepthFt: number | null;
  currentLevelFt: number | null;
  measurementDate: string | null;
}

export interface GroundwaterSummary {
  wells: GroundwaterWell[];
  nearestWell: GroundwaterWell | null;
  wellCount: number;
  /** True when USGS didn't answer, so "no wells" isn't known. */
  unanswered?: boolean;
}

const FIELD_MEASUREMENTS_ENDPOINT = `${USGS_WATER_API}/field-measurements/items`;
const MONITORING_LOCATIONS_ENDPOINT = `${USGS_WATER_API}/monitoring-locations/items`;
const BOUNDING_BOX_HALF_SPAN_DEGREES = 0.5;
const GROUNDWATER_PARAMETER_CODE = "72019";
const EMPTY_RESULT: GroundwaterSummary = {
  wells: [],
  nearestWell: null,
  wellCount: 0,
};

type ModernFeature = {
  geometry?: {
    coordinates?: [number, number];
  };
  properties?: {
    monitoring_location_id?: string;
    value?: string | null;
    /** The day of the visit (UTC), with the hour apart from it when it is known. */
    time?: string;
    time_of_day?: string | null;
  };
};

type ModernFeatureCollection = {
  features?: ModernFeature[];
};

type MonitoringLocationFeature = {
  properties?: {
    id?: string;
    monitoring_location_number?: string;
    monitoring_location_name?: string;
    well_constructed_depth?: number | string | null;
  };
};

type MonitoringLocationCollection = {
  features?: MonitoringLocationFeature[];
};

function isUsCoordinate({ lat, lng }: Coordinates) {
  return isInUsTerritory(lat, lng);
}

function finalizeGroundwaterResult(wells: GroundwaterWell[]) {
  const sortedWells = [...wells].sort((a, b) => a.distanceKm - b.distanceKm);
  const nearestFive = sortedWells.slice(0, 5);

  return {
    wells: nearestFive,
    nearestWell: nearestFive[0] ?? null,
    wellCount: sortedWells.length,
  } satisfies GroundwaterSummary;
}

function buildFieldMeasurementsQueryUrl(coords: Coordinates) {
  const west = coords.lng - BOUNDING_BOX_HALF_SPAN_DEGREES;
  const south = coords.lat - BOUNDING_BOX_HALF_SPAN_DEGREES;
  const east = coords.lng + BOUNDING_BOX_HALF_SPAN_DEGREES;
  const north = coords.lat + BOUNDING_BOX_HALF_SPAN_DEGREES;
  const url = new URL(FIELD_MEASUREMENTS_ENDPOINT);

  url.searchParams.set("bbox", `${west},${south},${east},${north}`);
  url.searchParams.set("parameter_code", GROUNDWATER_PARAMETER_CODE);
  url.searchParams.set("time", "P30D");
  url.searchParams.set("sortby", "-time");
  url.searchParams.set("limit", "200");

  return url.toString();
}

async function fetchMonitoringLocationMap(siteIds: string[]) {
  if (!siteIds.length) {
    return new Map<
      string,
      {
        siteNumber: string;
        siteName: string;
        wellDepthFt: number | null;
      }
    >();
  }

  const url = new URL(MONITORING_LOCATIONS_ENDPOINT);
  url.searchParams.set("id", siteIds.join(","));
  url.searchParams.set("limit", String(siteIds.length));

  const response = await fetchWithTimeout(
    url.toString(),
    {
      headers: usgsWaterHeaders(),
      next: { revalidate: 60 * 60 * 12 },
    },
    EXTERNAL_TIMEOUTS.standard,
  );

  if (!response.ok) {
    return new Map<
      string,
      {
        siteNumber: string;
        siteName: string;
        wellDepthFt: number | null;
      }
    >();
  }

  const payload = (await response.json()) as MonitoringLocationCollection;

  return new Map(
    (payload.features ?? [])
      .map((feature) => {
        const id = feature.properties?.id?.trim() ?? "";
        if (!id) {
          return null;
        }

        return [
          id,
          {
            siteNumber:
              feature.properties?.monitoring_location_number?.trim() ??
              id.replace(/^USGS-/, ""),
            siteName:
              feature.properties?.monitoring_location_name?.trim() ?? "USGS monitoring well",
            wellDepthFt: parseUsgsNumber(feature.properties?.well_constructed_depth),
          },
        ] as const;
      })
      .filter(
        (
          entry,
        ): entry is readonly [
          string,
          {
            siteNumber: string;
            siteName: string;
            wellDepthFt: number | null;
          },
        ] => entry !== null,
      ),
  );
}

/** A bare date is midnight UTC, which shows as the day before in the US, so noon stands in for an unknown hour. */
function measurementTime(properties: ModernFeature["properties"]) {
  const day = properties?.time?.slice(0, 10);
  return day ? `${day}T${properties?.time_of_day || "12:00:00+00:00"}` : null;
}

async function fetchGroundwater(coords: Coordinates) {
  const response = await fetchWithTimeout(
    buildFieldMeasurementsQueryUrl(coords),
    {
      headers: usgsWaterHeaders(),
      next: { revalidate: 60 * 30 },
    },
    EXTERNAL_TIMEOUTS.standard,
  );

  if (!response.ok) {
    throw new Error(`USGS field-measurements request failed (${response.status}).`);
  }

  const payload = (await response.json()) as ModernFeatureCollection;
  const latestMeasurements = new Map<string, ModernFeature>();

  for (const feature of payload.features ?? []) {
    const siteId = feature.properties?.monitoring_location_id?.trim() ?? "";
    if (!siteId || latestMeasurements.has(siteId)) {
      continue;
    }

    latestMeasurements.set(siteId, feature);
  }

  if (!latestMeasurements.size) {
    return EMPTY_RESULT;
  }

  // The levels are still good when the names and depths don't load.
  const monitoringLocationMap = await fetchMonitoringLocationMap(
    Array.from(latestMeasurements.keys()),
  ).catch((): Awaited<ReturnType<typeof fetchMonitoringLocationMap>> => new Map());
  const wells = Array.from(latestMeasurements.entries())
    .map(([siteId, feature]): GroundwaterWell | null => {
      const coordinates = feature.geometry?.coordinates;
      const [lng, lat] = Array.isArray(coordinates) ? coordinates : [];

      if (typeof lat !== "number" || typeof lng !== "number") {
        return null;
      }

      const locationInfo = monitoringLocationMap.get(siteId);

      return {
        siteNumber: locationInfo?.siteNumber ?? siteId.replace(/^USGS-/, ""),
        siteName: locationInfo?.siteName ?? "USGS monitoring well",
        lat,
        lng,
        distanceKm: Number(calculateDistanceKm(coords, { lat, lng }).toFixed(1)),
        wellDepthFt: locationInfo?.wellDepthFt ?? null,
        currentLevelFt: parseUsgsNumber(feature.properties?.value),
        measurementDate: measurementTime(feature.properties),
      };
    })
    .filter((well): well is GroundwaterWell => well !== null);

  return wells.length ? finalizeGroundwaterResult(wells) : EMPTY_RESULT;
}

/** Throws when USGS doesn't answer, so the brief can say so instead of "no wells". */
export async function getNearbyGroundwaterWells(
  coords: Coordinates,
): Promise<GroundwaterSummary> {
  return isUsCoordinate(coords) ? fetchGroundwater(coords) : EMPTY_RESULT;
}
