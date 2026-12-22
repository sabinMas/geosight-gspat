import type { Coordinates } from "@/types";
import { calculateDistanceKm } from "@/lib/nearby-places";
import { getElementCoordinates, type OverpassElement, type OverpassJson } from "@/lib/overpass";

/**
 * Old, mapped features near a spot that tend to show up as shapes on
 * bare-earth LiDAR: mines, ruins, abandoned railroad grades, old townsites,
 * kilns, quarries. They come from OpenStreetMap, so this is what people have
 * mapped, not everything that's there.
 */

export const OLD_FEATURES_RADIUS_M = 4_000;
export const OLD_FEATURES_LIMIT = 8;

export type OldFeatureKind =
  | "mine"
  | "railroad"
  | "townsite"
  | "ruins"
  | "archaeological"
  | "kiln"
  | "quarry"
  | "fort"
  | "mill";

export const OLD_FEATURE_LABELS: Record<OldFeatureKind, string> = {
  mine: "Old mine",
  railroad: "Old railroad grade",
  townsite: "Old townsite",
  ruins: "Ruins",
  archaeological: "Archaeological site",
  kiln: "Old kiln",
  quarry: "Quarry",
  fort: "Old fort",
  mill: "Old mill",
};

export interface OldFeature {
  id: string;
  kind: OldFeatureKind;
  name: string | null;
  lat: number;
  lng: number;
  distanceM: number;
  bearingDeg: number;
  /** Ways and areas are placed at their middle, so a long grade may pass closer. */
  isLine: boolean;
}

export function buildOldFeaturesQuery(center: Coordinates, radiusM = OLD_FEATURES_RADIUS_M): string {
  const around = `(around:${Math.round(radiusM)},${center.lat.toFixed(6)},${center.lng.toFixed(6)})`;
  return `
    [out:json][timeout:20];
    (
      nwr["historic"~"^(mine|mine_shaft|mine_adit|ruins|archaeological_site|railway|kiln|lime_kiln|charcoal_pile|fort|mill|town|village|ghost_town)$"]${around};
      nw["man_made"~"^(mineshaft|adit)$"]${around};
      nw["disused:man_made"~"^(mineshaft|adit)$"]${around};
      way["railway"~"^(abandoned|disused|dismantled|razed)$"]${around};
      nwr["abandoned:place"]${around};
      nwr["landuse"="quarry"]${around};
    );
    out tags center 80;
  `;
}

export function classifyOldFeature(tags: Record<string, string> | undefined): OldFeatureKind | null {
  if (!tags) return null;
  const historic = tags.historic;
  const manMade = tags.man_made ?? tags["disused:man_made"];
  if (historic === "mine" || historic === "mine_shaft" || historic === "mine_adit") return "mine";
  if (manMade === "mineshaft" || manMade === "adit") return "mine";
  if (historic === "railway" || /^(abandoned|disused|dismantled|razed)$/.test(tags.railway ?? "")) {
    return "railroad";
  }
  if (tags["abandoned:place"] || historic === "town" || historic === "village" || historic === "ghost_town") {
    return "townsite";
  }
  if (historic === "ruins") return "ruins";
  if (historic === "archaeological_site") return "archaeological";
  if (historic === "kiln" || historic === "lime_kiln" || historic === "charcoal_pile") return "kiln";
  if (historic === "fort") return "fort";
  if (historic === "mill") return "mill";
  if (tags.landuse === "quarry") return "quarry";
  return null;
}

/** Degrees clockwise from north, from one point to another. */
export function bearingDegrees(from: Coordinates, to: Coordinates): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(to.lng - from.lng)) * Math.cos(toRad(to.lat));
  const x =
    Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat)) -
    Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(toRad(to.lng - from.lng));
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  return (degrees + 360) % 360;
}

function nameOf(tags: Record<string, string>): string | null {
  const name = tags.name ?? tags["abandoned:name"] ?? tags["old_name"] ?? tags["historic:name"];
  return name && name.trim() !== "" ? name.trim().slice(0, 80) : null;
}

/**
 * The nearest features first, one per name and kind, so a railroad mapped as
 * twenty short ways shows once.
 */
export function parseOldFeatures(
  json: OverpassJson,
  center: Coordinates,
  limit = OLD_FEATURES_LIMIT,
): OldFeature[] {
  const seen = new Set<string>();
  const features: OldFeature[] = [];
  const elements: OverpassElement[] = Array.isArray(json.elements) ? json.elements : [];
  for (const element of elements) {
    const kind = classifyOldFeature(element.tags);
    const where = getElementCoordinates(element);
    if (!kind || !where) continue;
    const name = nameOf(element.tags ?? {});
    const distanceM = calculateDistanceKm(center, where) * 1000;
    features.push({
      id: `${element.type}/${element.id}`,
      kind,
      name,
      lat: where.lat,
      lng: where.lng,
      distanceM,
      bearingDeg: bearingDegrees(center, where),
      isLine: element.type !== "node",
    });
  }
  features.sort((a, b) => a.distanceM - b.distanceM);
  const result: OldFeature[] = [];
  for (const feature of features) {
    // Unnamed features of one kind are kept apart unless they sit within ~150 m.
    const key = feature.name
      ? `${feature.kind}|${feature.name.toLowerCase()}`
      : `${feature.kind}|${Math.round(feature.lat * 700)}|${Math.round(feature.lng * 700)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(feature);
    if (result.length >= limit) break;
  }
  return result;
}

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function compassPoint(degrees: number): string {
  return COMPASS_POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}

/** "0.6 mi NE" style, or "Right at your spot". */
export function describeOldFeatureDistance(feature: Pick<OldFeature, "distanceM" | "bearingDeg">): string {
  if (feature.distanceM < 60) return "Right at your spot";
  const mi = feature.distanceM / 1609.344;
  const distance = mi < 0.1 ? `${Math.round((feature.distanceM * 3.28084) / 10) * 10} ft` : `${mi.toFixed(1)} mi`;
  return `${distance} ${compassPoint(feature.bearingDeg)}`;
}
