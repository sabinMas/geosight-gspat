import { fetchOverpass, getElementCoordinates, type OverpassElement } from "@/lib/overpass";
import type { Coordinates, FieldAccess, FieldAccessFeature, GeodataResult } from "@/types";

// This runs in the user's browser, so it works before the full brief has loaded and
// each person uses their own share of the public servers. The search stays small so it is quick on a phone signal.
export const FIELD_ACCESS_RADIUS_M = 2_000;
export const TRAILHEAD_RADIUS_M = 8_000;

const ROAD_KINDS = new Set([
  "motorway",
  "trunk",
  "primary",
  "secondary",
  "tertiary",
  "unclassified",
  "residential",
  "service",
  "track",
]);
const TRAIL_KINDS = new Set(["path", "footway", "bridleway"]);
const WATER_KINDS = new Set(["river", "stream", "canal", "ditch", "drain", "spring", "water"]);

export function buildFieldAccessQuery({ lat, lng }: Coordinates) {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const r = FIELD_ACCESS_RADIUS_M;
  return `[out:json][timeout:15];
(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|track|path|footway|bridleway)$"](around:${r},${at});
  way["waterway"~"^(river|stream|canal|ditch|drain)$"](around:${r},${at});
  way["natural"="water"](around:${r},${at});
  node["natural"="spring"](around:${r},${at});
  node["highway"="trailhead"](around:${TRAILHEAD_RADIUS_M},${at});
);
out tags geom qt;`;
}

const EARTH_RADIUS_KM = 6371;

/** Distance in km from a point to a segment, on a local flat projection (fine at these ranges). */
function pointToSegmentKm(p: Coordinates, a: Coordinates, b: Coordinates) {
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const toXY = (c: Coordinates) => ({
    x: ((c.lng - p.lng) * Math.PI * EARTH_RADIUS_KM * cosLat) / 180,
    y: ((c.lat - p.lat) * Math.PI * EARTH_RADIUS_KM) / 180,
  });
  const A = toXY(a);
  const B = toXY(b);
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, -(A.x * dx + A.y * dy) / lengthSq));
  const x = A.x + t * dx;
  const y = A.y + t * dy;
  return Math.sqrt(x * x + y * y);
}

/** Shortest distance from the spot to an element: along its line when we have one. */
export function distanceToElementKm(center: Coordinates, element: OverpassElement): number | null {
  const points = (element.geometry ?? [])
    .filter((point): point is { lat: number; lon: number } => Boolean(point))
    .map((point) => ({ lat: point.lat, lng: point.lon }));
  if (points.length === 1) {
    return pointToSegmentKm(center, points[0], points[0]);
  }
  if (points.length > 1) {
    let best = Infinity;
    for (let i = 1; i < points.length; i += 1) {
      best = Math.min(best, pointToSegmentKm(center, points[i - 1], points[i]));
    }
    return best;
  }
  const single = getElementCoordinates(element);
  return single ? pointToSegmentKm(center, single, single) : null;
}

function kindOf(element: OverpassElement): { group: "road" | "trail" | "water" | "trailhead"; kind: string } | null {
  const tags = element.tags ?? {};
  if (tags.highway === "trailhead") return { group: "trailhead", kind: "trailhead" };
  if (tags.highway && ROAD_KINDS.has(tags.highway)) return { group: "road", kind: tags.highway };
  if (tags.highway && TRAIL_KINDS.has(tags.highway)) return { group: "trail", kind: tags.highway };
  if (tags.waterway && WATER_KINDS.has(tags.waterway)) return { group: "water", kind: tags.waterway };
  if (tags.natural === "water") return { group: "water", kind: tags.water ?? "water" };
  if (tags.natural === "spring") return { group: "water", kind: "spring" };
  return null;
}

export function summarizeFieldAccess(
  center: Coordinates,
  elements: OverpassElement[],
  checkedAt = new Date().toISOString(),
): FieldAccess {
  const best: Record<"road" | "trail" | "water", FieldAccessFeature | null> = {
    road: null,
    trail: null,
    water: null,
  };
  const trailheads = new Set<number>();

  for (const element of elements) {
    const kind = kindOf(element);
    if (!kind) continue;
    if (kind.group === "trailhead") {
      trailheads.add(element.id);
      continue;
    }
    const distanceKm = distanceToElementKm(center, element);
    if (distanceKm === null || distanceKm * 1000 > FIELD_ACCESS_RADIUS_M) continue;
    const current = best[kind.group];
    if (!current || distanceKm < current.distanceKm) {
      const tags = element.tags ?? {};
      best[kind.group] = {
        name: tags.name ?? tags.ref ?? null,
        kind: kind.kind,
        distanceKm: Math.round(distanceKm * 100) / 100,
      };
    }
  }

  return {
    nearestRoad: best.road,
    nearestTrail: best.trail,
    nearestWater: best.water,
    trailheadCount: trailheads.size,
    searchRadiusM: FIELD_ACCESS_RADIUS_M,
    trailheadRadiusM: TRAILHEAD_RADIUS_M,
    checkedAt,
  };
}

/**
 * True until this device has looked up access for the brief. The lookup measures
 * along each road and stream, so it is more exact than the server's, and it still
 * works when the server can't reach Overpass at all.
 */
export function needsFieldAccess(geodata: GeodataResult | null | undefined) {
  return Boolean(geodata) && !geodata?.fieldAccess;
}

export function mergeFieldAccess(geodata: GeodataResult, access: FieldAccess): GeodataResult {
  const asNearest = (feature: FieldAccessFeature) => ({
    name: feature.name ?? feature.kind,
    distanceKm: feature.distanceKm,
  });
  return {
    ...geodata,
    fieldAccess: access,
    // Keep the server's answer when nothing turned up within the search radius here.
    nearestRoad: access.nearestRoad ? asNearest(access.nearestRoad) : geodata.nearestRoad,
    nearestWaterBody: access.nearestWater ? asNearest(access.nearestWater) : geodata.nearestWaterBody,
    amenities: geodata.amenities
      ? { ...geodata.amenities, trailheadCount: access.trailheadCount }
      : geodata.amenities,
  };
}

export async function fetchFieldAccess(center: Coordinates): Promise<FieldAccess> {
  const json = await fetchOverpass(buildFieldAccessQuery(center), 60 * 60, {
    near: center,
    patient: true,
  });
  return summarizeFieldAccess(center, json.elements ?? []);
}
