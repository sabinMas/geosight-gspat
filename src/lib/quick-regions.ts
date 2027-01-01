import type { Coordinates } from "@/types";

/** Three spots around the picked one, each about 5 to 7 miles off. */
export const QUICK_REGION_DIRECTIONS = [
  { id: "north", label: "North", latOffset: 0.1, lngOffset: 0 },
  { id: "east", label: "East", latOffset: 0, lngOffset: 0.12 },
  { id: "south", label: "South", latOffset: -0.08, lngOffset: 0 },
] as const;

export interface CachedQuickRegion {
  directionId: (typeof QUICK_REGION_DIRECTIONS)[number]["id"];
  coordinates: Coordinates;
  neighborhoodName: string;
  locality: string;
  countryName: string;
}

/**
 * Names for the list. Out in the country all three often land in one county,
 * so each name shows once, and every row says which way it is from the spot.
 */
export function describeQuickRegions(regions: CachedQuickRegion[]) {
  const seen = new Set<string>();
  return regions.flatMap((region) => {
    const name = region.neighborhoodName.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return [];
    seen.add(key);

    const direction = QUICK_REGION_DIRECTIONS.find((item) => item.id === region.directionId);
    const way = `${direction?.label ?? "Near"} of your spot`;
    const area = region.locality.trim();
    return [
      {
        coordinates: region.coordinates,
        name,
        detail: area && area.toLowerCase() !== key ? `${way}, ${area}` : way,
      },
    ];
  });
}
