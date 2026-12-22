import type { Coordinates } from "@/types";

/**
 * GPX waypoints and share links for a spot, so it can go straight into Gaia,
 * onX, CalTopo, Garmin or a friend's phone.
 */
export interface Waypoint extends Coordinates {
  name: string;
  elevationM?: number | null;
  description?: string | null;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function waypointXml(point: Waypoint): string {
  const lines = [`  <wpt lat="${point.lat.toFixed(6)}" lon="${point.lng.toFixed(6)}">`];
  if (typeof point.elevationM === "number" && Number.isFinite(point.elevationM)) {
    lines.push(`    <ele>${point.elevationM.toFixed(1)}</ele>`);
  }
  lines.push(`    <name>${escapeXml(point.name)}</name>`);
  if (point.description) lines.push(`    <desc>${escapeXml(point.description)}</desc>`);
  lines.push("  </wpt>");
  return lines.join("\n");
}

/** A GPX 1.1 file with one waypoint per spot. */
export function buildGpx(points: Waypoint[], title = "GeoSight spots", now = new Date()): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="GeoSight" xmlns="http://www.topografix.com/GPX/1/1">',
    "  <metadata>",
    `    <name>${escapeXml(title)}</name>`,
    `    <time>${now.toISOString()}</time>`,
    "  </metadata>",
    ...points.map(waypointXml),
    "</gpx>",
    "",
  ].join("\n");
}

/** A file name that works on every phone. */
export function gpxFilename(name: string): string {
  const safe = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${safe || "geosight-spot"}.gpx`;
}

/** A link that opens this spot in GeoSight. */
export function spotLink(origin: string, coords: Coordinates, name?: string | null): string {
  const params = new URLSearchParams({ lat: coords.lat.toFixed(6), lng: coords.lng.toFixed(6) });
  if (name) params.set("location", name);
  return `${origin.replace(/\/$/, "")}/explore?${params.toString()}`;
}

/** The text that goes with a shared spot, readable in any messaging app. */
export function spotShareText(coords: Coordinates, name?: string | null): string {
  const latLng = `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`;
  return name ? `${name} (${latLng})` : latLng;
}
