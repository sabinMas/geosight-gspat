import { distanceToElementKm } from "@/lib/field-access";
import { toBoundingBox } from "@/lib/geospatial";
import { locateElement } from "@/lib/nearby-search";
import { fetchOverpass, type OverpassElement, type OverpassJson, type OverpassOptions } from "@/lib/overpass";
import type { Coordinates } from "@/types";

/**
 * Nearest road, water and power line, plus counts of what's mapped around a spot.
 *
 * It used to download every street lamp, shop and field outline in the box, 3 MB
 * in a city, and mostly ran out of time. Now Overpass does the counting and sends
 * numbers, and only the features close to the spot come back with their lines.
 */

/**
 * How far out the nearest feature is looked for, in meters. The server tries the
 * next ring only when the one before it is empty, so the nearest is never missed
 * and a city answers from the first ring. The steps are small on purpose: a spot
 * just outside a city shouldn't pull in the whole city.
 */
export const NEAREST_RADII_M = [500, 1_200, 2_500, 5_000, 8_000, 12_000];

/** Roads you can drive. Footpaths, crossings and street lamps also carry a highway tag. */
const ROADS =
  '["highway"~"^((motorway|trunk|primary|secondary|tertiary)(_link)?|unclassified|residential|living_street|service|track|road)$"]';
const WATERWAYS = '["waterway"~"^(river|stream|tidal_channel|canal|ditch|drain)$"]';
const POWER_LINES = '["power"~"^(line|minor_line)$"]';

const NEAREST: Array<[set: string, selectors: string[]]> = [
  ["roads", [ROADS]],
  ["water", [WATERWAYS, '["natural"="water"]']],
  ["power", [POWER_LINES]],
];

const SCHOOLS = "school|college|university|kindergarten";
const HEALTHCARE = "hospital|clinic|doctors|pharmacy";
const FOOD = "restaurant|cafe|fast_food|bar|pub";
const TRANSIT_AMENITIES = "bus_station|ferry_terminal";

/** What each number counts, as lines of a union over the sets that COUNT_SETS fills. */
const COUNTS = {
  schoolCount: amenity(SCHOOLS),
  healthcareCount: amenity(HEALTHCARE),
  foodAndDrinkCount: amenity(FOOD),
  transitStopCount: [
    ...amenity(TRANSIT_AMENITIES),
    'node["highway"="bus_stop"](BOX)',
    'node["public_transport"~"^(platform|station|stop_position)$"](BOX)',
    'way["public_transport"~"^(platform|station)$"](BOX)',
    'node["railway"~"^(station|halt|tram_stop|subway_entrance)$"](BOX)',
  ],
  parkCount: ['node["leisure"="park"](BOX)', "way.parks"],
  trailheadCount: ['node["highway"="trailhead"](BOX)', 'way["highway"="trailhead"](BOX)'],
  commercialCount: [
    'node["shop"](BOX)',
    'way["shop"](BOX)',
    'node["office"](BOX)',
    'way["office"](BOX)',
    'node["tourism"~"^(museum|gallery|attraction)$"](BOX)',
    'way["tourism"~"^(museum|gallery|attraction)$"](BOX)',
    'way.landuse["landuse"~"^(commercial|retail)$"]',
  ],
  waterCover: [
    `way${WATERWAYS}(BOX)`,
    'way.natural["natural"="water"]',
    'way.landuse["landuse"~"^(reservoir|basin)$"]',
  ],
  vegetationCover: [
    'way.natural["natural"~"^(wood|scrub|wetland|grassland|heath)$"]',
    'way.landuse["landuse"~"^(forest|meadow|farmland|orchard|vineyard)$"]',
    "way.parks",
  ],
  urbanCover: ['way.landuse["landuse"~"^(residential|commercial|retail|education|railway)$"]'],
  barrenIndustrialCover: [
    'way.landuse["landuse"~"^(industrial|quarry|construction|brownfield)$"]',
    'way.natural["natural"~"^(bare_rock|beach|sand)$"]',
  ],
} satisfies Record<string, string[]>;

/** Read once, then sorted into the counts above, so each kind is looked up a single time. */
const COUNT_SETS = `way["landuse"](BOX)->.landuse;
way["natural"~"^(water|wood|scrub|wetland|grassland|heath|bare_rock|beach|sand)$"](BOX)->.natural;
way["leisure"="park"](BOX)->.parks;
(
  node["amenity"~"^(${[SCHOOLS, HEALTHCARE, FOOD, TRANSIT_AMENITIES].join("|")})$"](BOX);
  way["amenity"~"^(${[SCHOOLS, HEALTHCARE, FOOD, TRANSIT_AMENITIES].join("|")})$"](BOX);
)->.amenities;`;

function amenity(kinds: string) {
  return ["node", "way"].map((type) => `${type}.amenities["amenity"~"^(${kinds})$"]`);
}

type CountName = keyof typeof COUNTS;
const COUNT_NAMES = Object.keys(COUNTS) as CountName[];
export type InfrastructureCounts = Record<CountName, number>;

export interface InfrastructureFeature {
  /** Its name or number, or null when it has neither. */
  name: string | null;
  /** OpenStreetMap kind, for example "service", "stream" or "minor_line". */
  kind: string | null;
  distanceKm: number;
}

export interface NearbyInfrastructure {
  nearestRoad: InfrastructureFeature | null;
  nearestWater: InfrastructureFeature | null;
  nearestPower: InfrastructureFeature | null;
  counts: InfrastructureCounts;
}

const NO_COUNTS = Object.fromEntries(COUNT_NAMES.map((name) => [name, 0])) as InfrastructureCounts;

/** For callers that carry on without the map when it didn't answer. */
export const NO_INFRASTRUCTURE: NearbyInfrastructure = {
  nearestRoad: null,
  nearestWater: null,
  nearestPower: null,
  counts: NO_COUNTS,
};

/** Its name, or what it is when it has none ("service", "stream"). */
export function describeNearest(feature: InfrastructureFeature | null, fallbackName: string) {
  return { name: feature?.name ?? feature?.kind ?? fallbackName, distanceKm: feature?.distanceKm ?? null };
}

/** `countRadiusKm` is the box the counts cover, or null for the nearest features only. */
export function buildInfrastructureQuery(center: Coordinates, countRadiusKm: number | null) {
  const at = `${center.lat.toFixed(6)},${center.lng.toFixed(6)}`;
  // The brief gives up after 8 seconds, so there's no use in the server going on much longer.
  const lines = ["[out:json][timeout:10];"];

  for (const [set, selectors] of NEAREST) {
    NEAREST_RADII_M.forEach((radius, index) => {
      const search = `(${selectors.map((tags) => `way${tags}(around:${radius},${at});`).join("")})->.${set};`;
      lines.push(index === 0 ? search : `if (${set}.count(ways) == 0) { ${search} }`);
    });
  }
  lines.push(`(${NEAREST.map(([set]) => `.${set};`).join("")});`, "out tags geom qt;");

  if (countRadiusKm !== null) {
    const { south, west, north, east } = toBoundingBox(center, countRadiusKm);
    const box = [Math.max(south, -90), Math.max(west, -180), Math.min(north, 90), Math.min(east, 180)]
      .map((value) => value.toFixed(6))
      .join(",");
    const counts = COUNT_NAMES.map((name) => `(${COUNTS[name].map((line) => `${line};`).join("")});\nout count;`);
    lines.push([COUNT_SETS, ...counts].join("\n").replaceAll("BOX", box));
  }
  return lines.join("\n");
}

function nearestOf(center: Coordinates, elements: OverpassElement[]): InfrastructureFeature | null {
  let best: InfrastructureFeature | null = null;
  for (const element of elements) {
    const tags = element.tags ?? {};
    const km = distanceToElementKm(center, element);
    if (km === null) continue;
    // A spot in the middle of a lake is at the water, not as far off as its shore.
    const inWater =
      tags.natural === "water" && locateElement(center, element)?.nearest === center;
    const distanceKm = inWater ? 0 : km;
    if (best && best.distanceKm <= distanceKm) continue;
    best = {
      name: tags.name ?? tags.ref ?? null,
      kind: tags.highway ?? tags.waterway ?? tags.power ?? null,
      distanceKm,
    };
  }
  return best && { ...best, distanceKm: Number(best.distanceKm.toFixed(1)) };
}

export function readInfrastructure(
  center: Coordinates,
  json: OverpassJson,
  withCounts: boolean,
): NearbyInfrastructure {
  const elements = json.elements ?? [];
  const ways = elements.filter((element) => element.type === "way");
  // The counts come back without names, in the order they were asked for.
  const totals = elements
    .filter((element) => element.type === "count")
    .map((element) => Number(element.tags?.total));
  if (withCounts && (totals.length !== COUNT_NAMES.length || totals.some((total) => !Number.isFinite(total)))) {
    throw new Error("Overpass answered without all of the counts");
  }

  return {
    nearestRoad: nearestOf(center, ways.filter((way) => way.tags?.highway)),
    nearestWater: nearestOf(center, ways.filter((way) => way.tags?.waterway || way.tags?.natural === "water")),
    nearestPower: nearestOf(center, ways.filter((way) => way.tags?.power)),
    counts: withCounts
      ? (Object.fromEntries(COUNT_NAMES.map((name, index) => [name, totals[index]])) as InfrastructureCounts)
      : NO_COUNTS,
  };
}

export async function fetchNearbyInfrastructure(
  center: Coordinates,
  countRadiusKm: number | null,
  options: Pick<OverpassOptions, "fetchImpl" | "hedgeMs" | "signal"> = {},
): Promise<NearbyInfrastructure> {
  const json = await fetchOverpass(buildInfrastructureQuery(center, countRadiusKm), 60 * 60 * 6, {
    ...options,
    near: center,
  });
  return readInfrastructure(center, json, countRadiusKm !== null);
}
