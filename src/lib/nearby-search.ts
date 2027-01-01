import {
  calculateDistanceKm,
  describeRelativeLocation,
  shortLocationLabel,
} from "@/lib/nearby-places";
import { fetchOverpass, type OverpassElement, type OverpassOptions } from "@/lib/overpass";
import type { Coordinates, NearbyPlace, NearbyPlaceCategory } from "@/types";

/**
 * The nearest named places of one kind around a spot, from OpenStreetMap.
 *
 * Overpass can't sort by distance, and a limited answer is any matches in id
 * order. So the search starts small, where everything fits in one answer, and
 * widens only when too little turned up. That keeps the list really nearest and
 * the queries light: a city-wide search for landmarks timed out on every server.
 */

/** How many places the list shows. */
const LIST_SIZE = 8;
/** An answer this long was cut off, so the nearest may be missing from it. */
export const NEARBY_OUTPUT_LIMIT = 1_000;
const RELATION_OUTPUT_LIMIT = 200;
/** The route has 20 seconds in all. */
const TOTAL_BUDGET_MS = 17_000;
/** Less than this left isn't worth another query to a shared server. */
const MIN_QUERY_MS = 4_000;
const MAX_QUERIES = 3;

interface CategorySearch {
  /** Search radii in meters, smallest first. */
  radii: number[];
  /** Index of the radius to start with. */
  start: number;
  /** Selectors for points and lines. BOX is the area to search. */
  places: string[];
  /** Long-distance routes, which are mapped as relations. */
  routes?: string[];
}

const CATEGORY_SEARCHES: Record<NearbyPlaceCategory, CategorySearch> = {
  trail: {
    radii: [1_000, 4_000, 9_000, 18_000],
    start: 1,
    places: [
      'node["highway"="trailhead"]["name"]',
      'way["highway"="path"]["name"]',
      'way["route"="hiking"]["name"]',
    ],
    routes: ['relation["route"="hiking"]["name"]'],
  },
  hike: {
    radii: [5_000, 11_000, 22_000],
    start: 0,
    places: [
      'way["route"="hiking"]["name"]',
      'node["tourism"="viewpoint"]["name"]',
      'node["natural"="peak"]["name"]',
      'node["waterway"="waterfall"]["name"]',
    ],
    routes: ['relation["route"="hiking"]["name"]'],
  },
  restaurant: {
    radii: [300, 1_000, 3_000, 8_000],
    start: 1,
    places: [
      'node["amenity"~"^(restaurant|cafe|fast_food|bar|pub)$"]["name"]',
      'way["amenity"~"^(restaurant|cafe|fast_food|bar|pub)$"]["name"]',
    ],
  },
  landmark: {
    radii: [600, 2_000, 6_000, 16_000],
    start: 1,
    places: [
      'node["tourism"~"^(attraction|viewpoint|museum)$"]["name"]',
      'way["tourism"~"^(attraction|museum)$"]["name"]',
      // No name filter here: two "has this tag" filters together are what the servers choke on.
      // Unnamed ones are dropped when the answer is read.
      'node["historic"]',
      'node["leisure"="park"]["name"]',
      'way["leisure"="park"]["name"]',
    ],
  },
};

/** The smallest lat/lng box that holds the circle; much cheaper to search than the circle itself. */
function boxAround({ lat, lng }: Coordinates, radiusM: number): string {
  const dLat = radiusM / 111_000;
  const dLng = dLat / Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
  return [
    Math.max(lat - dLat, -90),
    Math.max(lng - dLng, -180),
    Math.min(lat + dLat, 90),
    Math.min(lng + dLng, 180),
  ]
    .map((value) => value.toFixed(6))
    .join(",");
}

export function buildNearbyQuery(category: NearbyPlaceCategory, center: Coordinates, radiusM: number) {
  const { places, routes } = CATEGORY_SEARCHES[category];
  const box = boxAround(center, radiusM);
  const lines = ["[out:json][timeout:12];", "(", ...places.map((selector) => `  ${selector}(${box});`), ");"];
  lines.push(`out tags geom ${NEARBY_OUTPUT_LIMIT};`);
  if (routes) {
    lines.push("(", ...routes.map((selector) => `  ${selector}(${box});`), ");");
    // Only the parts of a long route inside the box.
    lines.push(`out geom(${box}) ${RELATION_OUTPUT_LIMIT};`);
  }
  return lines.join("\n");
}

function buildAttributes(category: NearbyPlaceCategory, tags: Record<string, string>) {
  const attributes: string[] = [];

  if (category === "restaurant") {
    if (tags.cuisine) {
      attributes.push(tags.cuisine.replaceAll(";", ", "));
    }
    if (tags.amenity) {
      attributes.push(tags.amenity.replaceAll("_", " "));
    }
    if (tags.outdoor_seating === "yes") {
      attributes.push("Outdoor seating");
    }
  } else if (category === "trail" || category === "hike") {
    if (tags.route) {
      attributes.push(tags.route.replaceAll("_", " "));
    }
    if (tags.highway) {
      attributes.push(tags.highway.replaceAll("_", " "));
    }
    if (tags.surface) {
      attributes.push(tags.surface.replaceAll("_", " "));
    }
    if (tags.sac_scale) {
      attributes.push(`SAC ${tags.sac_scale}`);
    }
  } else {
    if (tags.tourism) {
      attributes.push(tags.tourism.replaceAll("_", " "));
    }
    if (tags.leisure) {
      attributes.push(tags.leisure.replaceAll("_", " "));
    }
    if (tags.historic) {
      attributes.push(tags.historic.replaceAll("_", " "));
    }
  }

  if (tags.website) {
    attributes.push("Has website");
  }

  return attributes.slice(0, 3);
}

function buildSummary(
  category: NearbyPlaceCategory,
  tags: Record<string, string>,
  locationName: string,
) {
  const locationLabel = shortLocationLabel(locationName);
  const nameParts: string[] = [];

  if (category === "restaurant") {
    nameParts.push("Nearby dining option");
  } else if (category === "trail") {
    nameParts.push("Mapped trail or trailhead");
  } else if (category === "hike") {
    nameParts.push("Outdoor destination with hike-oriented appeal");
  } else {
    nameParts.push("Local landmark or attraction");
  }

  if (tags.cuisine) {
    nameParts.push(`Cuisine: ${tags.cuisine.replaceAll(";", ", ")}`);
  }
  if (tags.description) {
    nameParts.push(tags.description);
  } else if (tags.tourism) {
    nameParts.push(`Tagged in OSM as ${tags.tourism.replaceAll("_", " ")}`);
  } else if (tags.amenity) {
    nameParts.push(`Tagged in OSM as ${tags.amenity.replaceAll("_", " ")}`);
  }

  nameParts.push(`Anchored to ${locationLabel}.`);
  return nameParts.join(". ");
}

type Point = { lat: number; lon: number };

/** The closest point of a line to the spot, on a local flat projection (fine at these ranges). */
function nearestOnLine(center: Coordinates, line: Array<Point | null>): Coordinates | null {
  const kx = Math.cos((center.lat * Math.PI) / 180);
  const flat = line.map((p) => (p ? { x: (p.lon - center.lng) * kx, y: p.lat - center.lat } : null));
  let best: { x: number; y: number } | null = null;
  const consider = (p: { x: number; y: number }) => {
    if (!best || Math.hypot(p.x, p.y) < Math.hypot(best.x, best.y)) best = p;
  };
  flat.forEach((b, i) => {
    if (!b) return;
    const a = i > 0 ? flat[i - 1] : null;
    if (!a) return consider(b);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / length2));
    consider({ x: a.x + t * dx, y: a.y + t * dy });
  });
  const found = best as { x: number; y: number } | null;
  return found ? { lat: center.lat + found.y, lng: center.lng + found.x / kx } : null;
}

function isInside(center: Coordinates, ring: Point[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (
      a.lat > center.lat !== b.lat > center.lat &&
      center.lng < ((b.lon - a.lon) * (center.lat - a.lat)) / (b.lat - a.lat) + a.lon
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Where an element is closest to the spot, and a point that stands for it on the map. */
export function locateElement(
  center: Coordinates,
  element: OverpassElement,
): { nearest: Coordinates; coordinates: Coordinates } | null {
  if (typeof element.lat === "number" && typeof element.lon === "number") {
    const point = { lat: element.lat, lng: element.lon };
    return { nearest: point, coordinates: point };
  }
  const lines = [
    element.geometry ?? [],
    ...(element.members ?? []).map(
      (member) =>
        member.geometry ??
        (typeof member.lat === "number" && typeof member.lon === "number"
          ? [{ lat: member.lat, lon: member.lon }]
          : []),
    ),
  ];
  const candidates = lines
    .map((line) => nearestOnLine(center, line))
    .filter((point): point is Coordinates => point !== null)
    .sort((a, b) => calculateDistanceKm(center, a) - calculateDistanceKm(center, b));
  const nearest = candidates[0];
  if (!nearest) return null;

  const ring = (element.geometry ?? []).filter((point): point is Point => point !== null);
  const first = ring[0];
  const last = ring[ring.length - 1];
  const isArea =
    element.type === "way" &&
    ring.length > 3 &&
    first.lat === last.lat &&
    first.lon === last.lon &&
    !element.tags?.highway &&
    !element.tags?.route;
  if (!isArea) return { nearest, coordinates: nearest };

  const lats = ring.map((point) => point.lat);
  const lons = ring.map((point) => point.lon);
  return {
    nearest: isInside(center, ring) ? center : nearest,
    coordinates: {
      lat: (Math.min(...lats) + Math.max(...lats)) / 2,
      lng: (Math.min(...lons) + Math.max(...lons)) / 2,
    },
  };
}

/** Named places within the radius, nearest first, one per name. */
function readPlaces(
  elements: OverpassElement[],
  coords: Coordinates,
  radiusM: number,
  locationName: string,
  category: NearbyPlaceCategory,
): NearbyPlace[] {
  const found: Array<{ km: number; place: NearbyPlace }> = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const where = tags.name ? locateElement(coords, element) : null;
    if (!where) continue;
    const km = calculateDistanceKm(coords, where.nearest);
    // The box has corners outside the circle; what's there may not be the nearest.
    if (km * 1000 > radiusM) continue;
    found.push({
      km,
      place: {
        id: `${category}-${element.type}-${element.id}`,
        name: tags.name,
        category,
        coordinates: where.coordinates,
        distanceKm: Number(km.toFixed(1)),
        relativeLocation: describeRelativeLocation(coords, where.nearest),
        summary: buildSummary(category, tags, locationName),
        attributes: buildAttributes(category, tags),
        source: "live",
      },
    });
  }
  found.sort((a, b) => a.km - b.km);
  const names = new Set<string>();
  return found.flatMap(({ place }) => {
    if (names.has(place.name)) return [];
    names.add(place.name);
    return [place];
  });
}

function wasCutOff(elements: OverpassElement[]) {
  const routes = elements.filter((element) => element.type === "relation").length;
  return elements.length - routes >= NEARBY_OUTPUT_LIMIT || routes >= RELATION_OUTPUT_LIMIT;
}

/**
 * The radius to try next, or null when the last answer will do. `complete` is
 * the widest search so far that wasn't cut off, `cutOff` the narrowest that was.
 */
export function nextRadiusIndex(
  radii: number[],
  complete: { index: number; count: number } | null,
  cutOff: number | null,
): number | null {
  const lowest = complete ? complete.index + 1 : 0;
  const highest = (cutOff ?? radii.length) - 1;
  if (complete && complete.count >= LIST_SIZE) return null;
  if (lowest > highest) return null;
  if (!complete || complete.count === 0) return highest;
  // With places spread evenly, this much further should fill the list.
  const needed = radii[complete.index] * Math.sqrt(LIST_SIZE / complete.count) * 1.2;
  const fits = radii.findIndex((radius, index) => index >= lowest && radius >= needed);
  return fits === -1 ? highest : Math.min(fits, highest);
}

/**
 * The nearest places of one kind, up to eight. An empty list means the widest
 * search came back with nothing mapped; it throws when OpenStreetMap didn't answer.
 */
export async function fetchNearbyPlaces(
  coords: Coordinates,
  locationName: string,
  category: NearbyPlaceCategory,
  {
    budgetMs = TOTAL_BUDGET_MS,
    ...options
  }: Pick<OverpassOptions, "fetchImpl" | "hedgeMs"> & { budgetMs?: number } = {},
): Promise<NearbyPlace[]> {
  const { radii, start } = CATEGORY_SEARCHES[category];
  const deadline = Date.now() + budgetMs;
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), budgetMs);
  let complete: { index: number; count: number } | null = null;
  let cutOff: number | null = null;
  /** Surely the nearest, from answers that fit. */
  let sure: NearbyPlace[] = [];
  /** From answers that were cut off: real places, but closer ones may be missing. */
  let partial: NearbyPlace[] = [];

  try {
    let index: number | null = start;
    for (let asked = 0; index !== null && asked < MAX_QUERIES; asked += 1) {
      if (asked > 0 && deadline - Date.now() < MIN_QUERY_MS) {
        break;
      }
      try {
        const json = await fetchOverpass(buildNearbyQuery(category, coords, radii[index]), 60 * 30, {
          ...options,
          near: coords,
          signal: giveUp.signal,
        });
        const elements = json.elements ?? [];
        const places = readPlaces(elements, coords, radii[index], locationName, category);
        if (wasCutOff(elements)) {
          cutOff = index;
          partial = places;
        } else {
          complete = { index, count: places.length };
          sure = places;
        }
      } catch (error) {
        // Places already found are still the nearest ones, so show those.
        if (sure.length === 0 && partial.length === 0) throw error;
        break;
      }
      index = nextRadiusIndex(radii, complete, cutOff);
    }
  } finally {
    clearTimeout(timer);
  }

  const names = new Set(sure.map((place) => place.name));
  const places = [...sure, ...partial.filter((place) => !names.has(place.name))].slice(0, LIST_SIZE);
  if (places.length === 0 && complete?.index !== radii.length - 1) {
    throw new Error("Nearby places ran out of time before the widest search");
  }
  return places;
}
