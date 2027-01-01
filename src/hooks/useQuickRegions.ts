"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useMemo, useState } from "react";
import { reverseGeocodeCoordinates } from "@/lib/location-search";
import {
  describeQuickRegions,
  QUICK_REGION_DIRECTIONS,
  type CachedQuickRegion,
} from "@/lib/quick-regions";
import { Coordinates, RegionSelection } from "@/types";
import { buildRegion } from "./useGlobeInteraction";

const QUICK_REGION_CACHE_PREFIX = "geosight-quick-regions";

function getCacheKey(coords: Coordinates) {
  return `${QUICK_REGION_CACHE_PREFIX}:${coords.lat.toFixed(3)}:${coords.lng.toFixed(3)}`;
}

function getDisplayNeighborhood(
  name: string | null | undefined,
  district?: string | null,
  locality?: string | null,
) {
  const cleanedDistrict = district?.trim();
  const cleanedName = name?.split(",")[0]?.trim();
  const looksAdministrative =
    cleanedDistrict !== undefined &&
    /improvement district|county|regional district|census division|administrative|municipality|province|region/i.test(
      cleanedDistrict,
    );

  if (cleanedDistrict && !looksAdministrative && cleanedDistrict !== locality?.trim()) {
    return cleanedDistrict;
  }

  if (cleanedName) {
    return cleanedName;
  }

  if (cleanedDistrict) {
    return cleanedDistrict;
  }

  return locality?.trim() ?? "Nearby area";
}

function toRegionSelections(regions: CachedQuickRegion[]) {
  return describeQuickRegions(regions).map((region) =>
    buildRegion(region.coordinates, region.name, region.detail),
  );
}

async function generateQuickRegionCache(selectedPoint: Coordinates) {
  const origin = await reverseGeocodeCoordinates(selectedPoint.lat, selectedPoint.lng, 10);
  const locality =
    origin?.locality ??
    origin?.district ??
    origin?.name.split(",")[0]?.trim() ??
    "Nearby";
  const countryName = origin?.countryName ?? origin?.countryCode?.toUpperCase() ?? "Unknown";

  const results = await Promise.all(
    QUICK_REGION_DIRECTIONS.map(async (direction) => {
      const coordinates = {
        lat: selectedPoint.lat + direction.latOffset,
        lng: selectedPoint.lng + direction.lngOffset,
      };

      try {
        const reverse = await reverseGeocodeCoordinates(coordinates.lat, coordinates.lng, 14);

        return {
          directionId: direction.id,
          coordinates,
          neighborhoodName: getDisplayNeighborhood(
            reverse?.name,
            reverse?.district,
            reverse?.locality,
          ),
          locality: reverse?.locality ?? locality,
          countryName: reverse?.countryName ?? countryName,
        } satisfies CachedQuickRegion;
      } catch {
        return {
          directionId: direction.id,
          coordinates,
          neighborhoodName: `${direction.label} of ${locality}`,
          locality,
          countryName,
        } satisfies CachedQuickRegion;
      }
    }),
  );

  return results;
}

export function useQuickRegions(
  selectedPoint: Coordinates,
  locationReady: boolean,
  profileId: string,
) {
  const [quickRegions, setQuickRegions] = useState<RegionSelection[]>([]);
  const [quickRegionsLoading, setQuickRegionsLoading] = useState(false);

  const cacheKey = useMemo(() => getCacheKey(selectedPoint), [selectedPoint]);

  useEffect(() => {
    if (!locationReady) {
      setQuickRegions([]);
      setQuickRegionsLoading(false);
      return;
    }

    if (typeof window !== "undefined") {
      const cached = window.sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as CachedQuickRegion[];
          setQuickRegions(toRegionSelections(parsed));
          setQuickRegionsLoading(false);
          return;
        } catch {
          window.sessionStorage.removeItem(cacheKey);
        }
      }
    }

    let cancelled = false;
    setQuickRegionsLoading(true);

    async function run() {
      try {
        const generated = await generateQuickRegionCache(selectedPoint);
        if (cancelled) {
          return;
        }

        if (typeof window !== "undefined") {
          window.sessionStorage.setItem(cacheKey, JSON.stringify(generated));
        }

        setQuickRegions(toRegionSelections(generated));
      } catch (error) {
        if (!cancelled) {
          Sentry.captureMessage("Quick regions generation failed", {
            level: "warning",
            extra: {
              error: String(error),
              selectedPoint,
              profileId,
            },
          });
          setQuickRegions([]);
        }
      } finally {
        if (!cancelled) {
          setQuickRegionsLoading(false);
        }
      }
    }

    void run();

    return () => {
      cancelled = true;
    };
  }, [cacheKey, locationReady, profileId, selectedPoint]);

  return { quickRegions, quickRegionsLoading };
}
