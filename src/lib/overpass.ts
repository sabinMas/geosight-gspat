import { BoundingBox, Coordinates, NearbyPlace, NearbyPlaceCategory } from "@/types";
import {
  calculateDistanceKm,
  describeRelativeLocation,
  shortLocationLabel,
} from "@/lib/nearby-places";

/**
 * Public Overpass servers whose operators let websites and apps use them.
 *
 * overpass-api.de is left out on purpose. It is reserved for OpenStreetMap
 * mapping work, asks websites and apps not to use it, and answers GeoSight with
 * HTTP 406. Please don't add it back or work around that block.
 * Terms: https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances
 */
export const OVERPASS_WORLDWIDE = "https://overpass.private.coffee/api/interpreter";
export const OVERPASS_LAST_RESORT = "https://maps.mail.ru/osm/tools/overpass/api/interpreter";
/** One small server per continent, free without a key, at most 4 queries at a time per address. */
const OVERPASS_REGIONAL = "https://ovp.dresel.systems";

/**
 * The regional server that surely holds this spot, or null. Each one only has its
 * own continent and answers "nothing here" outside it, which would read as "no
 * trails" or "no mines", so these boxes stay well inside each continent.
 */
export function regionalOverpassEndpoint(near: Coordinates | null | undefined): string | null {
  if (!near) return null;
  const { lat, lng } = near;
  const within = (south: number, north: number, west: number, east: number) =>
    lat >= south && lat <= north && lng >= west && lng <= east;

  const northAmerica =
    within(28, 72, -168, -65) ||
    within(43, 72, -65, -52) ||
    within(17, 28, -114, -95) ||
    within(24.6, 28, -83, -80);
  if (northAmerica) return `${OVERPASS_REGIONAL}/api-na/interpreter`;
  if (within(-55, 6, -82, -62) || within(-50, 6, -62, -34)) {
    return `${OVERPASS_REGIONAL}/api-sa/interpreter`;
  }
  if (within(38, 71, -9.5, 24)) return `${OVERPASS_REGIONAL}/api/interpreter`;
  return null;
}

/** Servers to try, in order. */
export function overpassEndpoints(near?: Coordinates | null): string[] {
  const regional = regionalOverpassEndpoint(near);
  return regional
    ? [OVERPASS_WORLDWIDE, regional, OVERPASS_LAST_RESORT]
    : [OVERPASS_WORLDWIDE, OVERPASS_LAST_RESORT];
}

// The next server starts when the one before it fails, or hasn't answered within
// OVERPASS_HEDGE_MS. Whichever answers first wins and the others are cancelled.
const OVERPASS_PER_MIRROR_TIMEOUT_MS = 12_000;
const OVERPASS_HEDGE_MS = 3_000;
/** "Please wait 10 seconds before you send another request", says a busy server. */
const OVERPASS_SAME_SERVER_WAIT_MS = 10_000;

export interface OverpassOptions {
  /** Where the query looks, so the server for that continent can help. */
  near?: Coordinates | null;
  /**
   * Ask the first server once more when all have failed. It sends each query to
   * one of several machines, and on Dec 31, 2026 about half of them were too busy
   * while the rest answered. This adds up to 10 seconds, so it is for lookups a
   * person asked for and is waiting on, not for the full brief.
   */
  patient?: boolean;
  fetchImpl?: FetchLike;
  hedgeMs?: number;
  sameServerWaitMs?: number;
}
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded; charset=UTF-8";

function overpassHeaders(): Record<string, string> {
  // In the browser only a form content type is sent, so the request needs no CORS
  // preflight. On the server, these services ask for a User-Agent that names the app.
  if (typeof window !== "undefined") {
    return { "Content-Type": FORM_CONTENT_TYPE };
  }
  return {
    "User-Agent": "GeoSight/2.0 (+https://geosight-gspat.vercel.app)",
    "Content-Type": FORM_CONTENT_TYPE,
  };
}

type FetchLike = typeof fetch;

export type OverpassJson = { elements?: OverpassElement[]; remark?: string };

/** Overpass error pages carry the reason in <p><strong>Error</strong>: …</p>. */
function overpassErrorText(text: string) {
  const stripped = text
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const match = stripped.match(/Error\s*:?\s*(.{0,160})/i);
  return (match ? match[1] : stripped.slice(0, 160)).trim();
}

export function parseOverpassJson(text: string): OverpassJson {
  let json: OverpassJson;
  try {
    json = JSON.parse(text) as OverpassJson;
  } catch {
    throw new Error(`not JSON: ${overpassErrorText(text)}`);
  }
  // A query that runs out of time or memory still answers JSON, with a remark and
  // whatever elements it got so far. That partial answer is not trustworthy.
  if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) {
    throw new Error(`remark: ${json.remark.slice(0, 160)}`);
  }
  return json;
}

export async function fetchOverpass(
  query: string,
  cacheSeconds: number,
  {
    near = null,
    patient = false,
    fetchImpl = fetch,
    hedgeMs = OVERPASS_HEDGE_MS,
    sameServerWaitMs = OVERPASS_SAME_SERVER_WAIT_MS,
  }: OverpassOptions = {},
): Promise<OverpassJson> {
  const body = `data=${encodeURIComponent(query)}`;
  const endpoints = overpassEndpoints(near);
  if (patient) endpoints.push(endpoints[0]);
  const controllers = endpoints.map(() => new AbortController());
  const errors: string[] = [];
  let settled = false;

  const attempt = async (index: number): Promise<OverpassJson> => {
    const endpoint = endpoints[index];
    const controller = controllers[index];
    const timeout = setTimeout(() => controller.abort("timeout"), OVERPASS_PER_MIRROR_TIMEOUT_MS);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        body,
        headers: overpassHeaders(),
        signal: controller.signal,
        next: { revalidate: cacheSeconds },
      } as RequestInit);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      // A busy or failing mirror can answer 200 with an XHTML error page, so only
      // a reply that parses as Overpass JSON counts as an answer.
      const text = await response.text();
      return parseOverpassJson(text);
    } catch (err) {
      if (!settled) {
        const reason =
          controller.signal.reason === "timeout"
            ? `no answer in ${OVERPASS_PER_MIRROR_TIMEOUT_MS / 1000}s`
            : err instanceof Error
              ? err.message
              : String(err);
        errors.push(`${new URL(endpoint).host}: ${reason}`);
      }
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  };

  return new Promise<OverpassJson>((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const begin = Date.now();

    const startNext = () => {
      clearTimeout(hedge);
      if (settled || started >= endpoints.length) return;
      const index = started;
      const repeat = endpoints.indexOf(endpoints[index]) < index;
      const wait = repeat ? begin + sameServerWaitMs - Date.now() : 0;
      if (wait > 0) {
        hedge = setTimeout(startNext, wait);
        return;
      }
      started += 1;
      if (started < endpoints.length) {
        hedge = setTimeout(startNext, hedgeMs);
      }
      attempt(index).then(
        (json) => {
          if (settled) return;
          settled = true;
          clearTimeout(hedge);
          controllers.forEach((controller, other) => {
            if (other !== index) controller.abort("lost");
          });
          resolve(json);
        },
        () => {
          if (settled) return;
          failed += 1;
          if (failed === endpoints.length) {
            settled = true;
            clearTimeout(hedge);
            console.warn(`[overpass] all mirrors failed: ${errors.join("; ")}`);
            reject(new Error(`All Overpass mirrors failed (${errors.join("; ")})`));
            return;
          }
          startNext();
        },
      );
    };

    startNext();
  });
}

export type OverpassElement = {
  id: number;
  type: string;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  /** Present when the query asks for `out geom`. */
  geometry?: Array<{ lat: number; lon: number } | null>;
  tags?: Record<string, string>;
};

export type AmenitySignals = {
  schoolCount: number;
  healthcareCount: number;
  foodAndDrinkCount: number;
  transitStopCount: number;
  parkCount: number;
  trailheadCount: number;
  commercialCount: number;
};

const CATEGORY_QUERIES: Record<NearbyPlaceCategory, { radiusMeters: number; body: string }> = {
  trail: {
    radiusMeters: 18000,
    body: `
      node["highway"="trailhead"](around:RADIUS,LAT,LNG);
      way["highway"="path"]["name"](around:RADIUS,LAT,LNG);
      way["route"="hiking"]["name"](around:RADIUS,LAT,LNG);
      relation["route"="hiking"]["name"](around:RADIUS,LAT,LNG);
    `,
  },
  hike: {
    radiusMeters: 22000,
    body: `
      relation["route"="hiking"]["name"](around:RADIUS,LAT,LNG);
      way["route"="hiking"]["name"](around:RADIUS,LAT,LNG);
      node["tourism"="viewpoint"]["name"](around:RADIUS,LAT,LNG);
      node["natural"="peak"]["name"](around:RADIUS,LAT,LNG);
      node["waterway"="waterfall"]["name"](around:RADIUS,LAT,LNG);
    `,
  },
  restaurant: {
    radiusMeters: 8000,
    body: `
      node["amenity"~"restaurant|cafe|fast_food|bar|pub"]["name"](around:RADIUS,LAT,LNG);
      way["amenity"~"restaurant|cafe|fast_food|bar|pub"]["name"](around:RADIUS,LAT,LNG);
    `,
  },
  landmark: {
    radiusMeters: 16000,
    body: `
      node["tourism"~"attraction|viewpoint|museum"]["name"](around:RADIUS,LAT,LNG);
      way["tourism"~"attraction|museum"]["name"](around:RADIUS,LAT,LNG);
      node["historic"]["name"](around:RADIUS,LAT,LNG);
      node["leisure"="park"]["name"](around:RADIUS,LAT,LNG);
      way["leisure"="park"]["name"](around:RADIUS,LAT,LNG);
    `,
  },
};

function clampCoordinate(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function sanitizeBoundingBox(bbox: BoundingBox) {
  return {
    south: clampCoordinate(bbox.south, -90, 90),
    north: clampCoordinate(bbox.north, -90, 90),
    west: clampCoordinate(bbox.west, -180, 180),
    east: clampCoordinate(bbox.east, -180, 180),
  };
}

function buildNearbyQuery(category: NearbyPlaceCategory, center: Coordinates) {
  const template = CATEGORY_QUERIES[category];
  return `
    [out:json][timeout:20];
    (
      ${template.body
        .replaceAll("RADIUS", String(template.radiusMeters))
        .replaceAll("LAT", center.lat.toFixed(6))
        .replaceAll("LNG", center.lng.toFixed(6))}
    );
    out tags center 30;
  `;
}

export function getElementCoordinates(element: OverpassElement) {
  if (typeof element.lat === "number" && typeof element.lon === "number") {
    return {
      lat: element.lat,
      lng: element.lon,
    };
  }

  if (element.center) {
    return {
      lat: element.center.lat,
      lng: element.center.lon,
    };
  }

  return null;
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

export async function fetchNearbyInfrastructure(bbox: BoundingBox) {
  const safeBox = sanitizeBoundingBox(bbox);
  // Relations for land use, forests, shops and the like are left out: in forested
  // country they are huge multipolygons that made this query time out.
  const query = `
    [out:json][timeout:15];
    (
      node["highway"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["highway"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["power"~"line|minor_line"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      relation["power"~"line|minor_line"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["waterway"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["waterway"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      relation["waterway"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["natural"~"water|wood|scrub|wetland|grassland|heath|bare_rock|beach|sand"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["natural"~"water|wood|scrub|wetland|grassland|heath|bare_rock|beach|sand"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["landuse"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["landuse"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["amenity"~"school|college|university|kindergarten|hospital|clinic|doctors|pharmacy|restaurant|cafe|fast_food|bar|pub|bus_station|ferry_terminal"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["amenity"~"school|college|university|kindergarten|hospital|clinic|doctors|pharmacy|restaurant|cafe|fast_food|bar|pub|bus_station|ferry_terminal"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["shop"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["shop"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["office"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["office"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["public_transport"~"platform|station|stop_position"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["public_transport"~"platform|station"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["railway"~"station|halt|tram_stop|subway_entrance"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["highway"="bus_stop"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["highway"="trailhead"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["leisure"="park"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["leisure"="park"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      way["tourism"~"museum|gallery|attraction"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
      node["tourism"~"museum|gallery|attraction"](${safeBox.south},${safeBox.west},${safeBox.north},${safeBox.east});
    );
    out tags center;
  `;

  return fetchOverpass(query, 60 * 60 * 6, {
    near: {
      lat: (safeBox.south + safeBox.north) / 2,
      lng: (safeBox.west + safeBox.east) / 2,
    },
  });
}

export async function fetchNearbyPlaces(
  coords: Coordinates,
  locationName: string,
  category: NearbyPlaceCategory,
) {
  const query = buildNearbyQuery(category, coords);
  const json = await fetchOverpass(query, 60 * 30, { near: coords });
  const elements = json.elements ?? [];

  const mappedPlaces: Array<NearbyPlace | null> = elements
    .map((element) => {
      const elementCoords = getElementCoordinates(element);
      const tags = element.tags ?? {};

      if (!elementCoords || !tags.name) {
        return null;
      }

      const distanceKm = Number(calculateDistanceKm(coords, elementCoords).toFixed(1));
      return {
        id: `${category}-${element.type}-${element.id}`,
        name: tags.name,
        category,
        coordinates: elementCoords,
        distanceKm,
        relativeLocation: describeRelativeLocation(coords, elementCoords),
        summary: buildSummary(category, tags, locationName),
        attributes: buildAttributes(category, tags),
        source: "live" as const,
      };
    })
    ;

  const livePlaces = mappedPlaces
    .filter((place): place is NearbyPlace => place !== null)
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity))
    .filter(
      (place, index, all) =>
        all.findIndex((candidate) => candidate.name === place.name) === index,
    )
    .slice(0, 8);

  if (livePlaces.length > 0) {
    return livePlaces;
  }

  return [];
}

export function buildAmenitySignals(elements: OverpassElement[]): AmenitySignals {
  const counts: AmenitySignals = {
    schoolCount: 0,
    healthcareCount: 0,
    foodAndDrinkCount: 0,
    transitStopCount: 0,
    parkCount: 0,
    trailheadCount: 0,
    commercialCount: 0,
  };

  const seen = new Set<string>();

  for (const element of elements) {
    const tags = element.tags ?? {};
    const key = `${element.type}-${element.id}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const amenity = tags.amenity ?? "";
    const railway = tags.railway ?? "";
    const publicTransport = tags.public_transport ?? "";
    const shop = tags.shop ?? "";
    const leisure = tags.leisure ?? "";
    const highway = tags.highway ?? "";
    const tourism = tags.tourism ?? "";

    if (["school", "college", "university", "kindergarten"].includes(amenity)) {
      counts.schoolCount += 1;
    }

    if (["hospital", "clinic", "doctors", "pharmacy"].includes(amenity)) {
      counts.healthcareCount += 1;
    }

    if (["restaurant", "cafe", "fast_food", "bar", "pub"].includes(amenity)) {
      counts.foodAndDrinkCount += 1;
    }

    if (
      amenity === "bus_station" ||
      amenity === "ferry_terminal" ||
      highway === "bus_stop" ||
      ["platform", "station", "stop_position"].includes(publicTransport) ||
      ["station", "halt", "tram_stop", "subway_entrance"].includes(railway)
    ) {
      counts.transitStopCount += 1;
    }

    if (leisure === "park") {
      counts.parkCount += 1;
    }

    if (
      highway === "trailhead" ||
      tourism === "trailhead" ||
      tourism === "viewpoint" ||
      tags.route === "hiking"
    ) {
      counts.trailheadCount += 1;
    }

    if (
      shop ||
      tags.office ||
      ["commercial", "retail"].includes(tags.landuse ?? "") ||
      ["marketplace", "mall"].includes(tags.shop ?? "") ||
      ["attraction", "museum", "gallery"].includes(tags.tourism ?? "")
    ) {
      counts.commercialCount += 1;
    }
  }

  return counts;
}
