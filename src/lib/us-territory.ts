/**
 * Is a point in the United States (or its Caribbean and Pacific territories
 * in the Americas)? Used to decide whether to call US-only sources such as
 * USGS NWIS, NWS alerts, FEMA, FCC and the ASCE 7 seismic maps.
 *
 * This replaces a lat/lng box (lat 18–72, lng −180 to −64) that also caught
 * most of Canada, northern Mexico, Cuba, the Bahamas and Hispaniola, sending
 * those points to US-only APIs that return nothing there and skipping the
 * global fallbacks.
 *
 * The outlines are hand-simplified (tens of vertices). Land borders are
 * accurate to roughly 5–20 km, so a point within a few kilometres of the
 * border can land on either side; both answers still give a useful brief
 * there. Coastlines are drawn generously offshore, since US-only sources
 * cover near-shore waters and no other country is nearby.
 *
 * Rings are [lng, lat] pairs.
 */

type Ring = ReadonlyArray<readonly [number, number]>;

const CONTIGUOUS_US: Ring = [
  // Strait of Juan de Fuca and Haro Strait up to the 49th parallel.
  [-125.5, 48.5],
  [-123.3, 48.28],
  [-123.2, 48.7],
  [-123.05, 49.0],
  // 49th parallel to Lake of the Woods, Rainy River, Pigeon River.
  [-95.15, 49.0],
  [-95.15, 49.38],
  [-94.8, 49.32],
  [-94.6, 48.72],
  [-93.0, 48.62],
  [-91.4, 48.06],
  [-89.6, 48.0],
  // Lake Superior, St Marys River, Lake Huron.
  [-88.4, 48.3],
  [-84.9, 46.9],
  [-84.1, 46.5],
  [-83.6, 46.1],
  [-82.4, 45.3],
  [-82.4, 43.0],
  // St Clair River, Detroit River, Lake Erie, Niagara River.
  [-82.5, 42.6],
  [-83.1, 42.05],
  [-82.7, 41.68],
  [-81.3, 42.15],
  [-80.0, 42.4],
  [-78.92, 42.85],
  [-79.05, 43.27],
  // Lake Ontario, St Lawrence, 45th parallel.
  [-77.5, 43.6],
  [-76.35, 44.1],
  [-75.3, 44.85],
  [-74.7, 45.0],
  [-71.5, 45.01],
  [-71.1, 45.3],
  [-70.8, 45.4],
  [-70.0, 46.7],
  [-69.22, 47.45],
  [-68.3, 47.35],
  [-67.8, 47.07],
  [-67.78, 45.7],
  [-67.4, 45.2],
  [-67.0, 44.78],
  // Atlantic, generously offshore but clear of Nova Scotia and the Bahamas.
  [-66.6, 44.4],
  [-69.0, 41.0],
  [-73.5, 39.3],
  [-74.6, 38.0],
  [-75.1, 35.6],
  [-76.6, 34.0],
  [-79.5, 31.6],
  [-80.0, 28.5],
  [-79.85, 26.9],
  [-79.95, 25.5],
  [-80.05, 25.1],
  // Florida Keys and Dry Tortugas, north of Cuba.
  [-80.3, 24.6],
  [-81.8, 24.4],
  [-83.1, 24.45],
  // Gulf of Mexico, US side.
  [-84.0, 25.5],
  [-86.0, 27.0],
  [-90.0, 27.6],
  [-94.0, 27.6],
  [-96.6, 26.0],
  // Rio Grande from the mouth to El Paso.
  [-97.14, 25.96],
  [-97.5, 25.85],
  [-98.3, 26.07],
  [-99.1, 26.42],
  [-99.48, 27.48],
  [-100.3, 28.3],
  [-100.65, 29.08],
  [-101.4, 29.77],
  [-102.4, 29.78],
  [-103.1, 28.97],
  [-104.4, 29.57],
  [-104.7, 30.2],
  [-105.0, 30.68],
  [-106.0, 31.39],
  [-106.53, 31.78],
  // New Mexico, Arizona and California land border.
  [-108.21, 31.78],
  [-108.21, 31.33],
  [-111.07, 31.33],
  [-114.81, 32.49],
  [-114.72, 32.72],
  [-117.12, 32.53],
  // Pacific, offshore enough to include the Channel Islands.
  [-117.6, 32.3],
  [-121.0, 33.0],
  [-125.0, 40.0],
  [-125.5, 46.0],
];

const ALASKA: Ring = [
  [-141.0, 72.0],
  [-141.0, 60.3],
  [-139.0, 60.0],
  [-137.5, 59.2],
  [-135.5, 59.8],
  [-133.5, 58.5],
  [-132.0, 57.0],
  [-130.0, 56.0],
  [-130.0, 55.0],
  [-130.8, 54.6],
  [-134.0, 54.4],
  [-180.0, 50.5],
  [-180.0, 72.0],
];

/** Western Aleutians, across the antimeridian. */
const ALEUTIANS_WEST: Ring = [
  [171.5, 51.5],
  [180.0, 51.5],
  [180.0, 54.0],
  [171.5, 54.0],
];

const HAWAII: Ring = [
  [-161.0, 18.5],
  [-154.5, 18.5],
  [-154.5, 22.6],
  [-161.0, 22.6],
];

/** Puerto Rico and the US Virgin Islands, stopping short of the BVI. */
const PUERTO_RICO_USVI: Ring = [
  [-67.95, 17.6],
  [-64.5, 17.6],
  [-64.5, 18.1],
  [-64.67, 18.39],
  [-65.2, 18.6],
  [-67.95, 18.6],
];

const US_RINGS: Ring[] = [CONTIGUOUS_US, ALASKA, ALEUTIANS_WEST, HAWAII, PUERTO_RICO_USVI];

function pointInRing(lng: number, lat: number, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** How far the simplified outline can sit from the real border. */
const OUTLINE_SLACK_KM = 20;
const KM_PER_DEGREE = 111.32;

function kmToSegment(
  lat: number,
  lng: number,
  [lngA, latA]: readonly [number, number],
  [lngB, latB]: readonly [number, number],
) {
  const kmPerLng = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  const ax = (lngA - lng) * kmPerLng;
  const ay = (latA - lat) * KM_PER_DEGREE;
  const dx = (lngB - lngA) * kmPerLng;
  const dy = (latB - latA) * KM_PER_DEGREE;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/**
 * In the US, or close enough to the outline that it could be. Use this before
 * telling someone a US-only source doesn't cover their spot: the outline
 * leaves out real US ground such as Niagara Falls NY, Calais ME, Eagle Pass
 * TX and part of Big Bend. Banff and most of northern Mexico are well clear.
 */
export function isInOrNearUs(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    isInUsTerritory(lat, lng) ||
    US_RINGS.some((ring) =>
      ring.some((point, i) => kmToSegment(lat, lng, point, ring[(i + 1) % ring.length]) <= OUTLINE_SLACK_KM),
    )
  );
}

export function isInUsTerritory(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return US_RINGS.some((ring) => pointInRing(lng, lat, ring));
}
