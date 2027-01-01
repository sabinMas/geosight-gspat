import { Coordinates } from "@/types";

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
  /** Gives up on every server when it aborts, for callers with their own time budget. */
  signal?: AbortSignal;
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
    signal,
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
  /** Servers still working on this query. Sending a second copy only makes them refuse both. */
  const unanswered = new Set<string>();
  let settled = false;

  const attempt = async (index: number): Promise<OverpassJson> => {
    const endpoint = endpoints[index];
    const controller = controllers[index];
    if (unanswered.has(endpoint)) {
      errors.push(`${new URL(endpoint).host}: still working on the first try`);
      throw new Error("still working on the first try");
    }
    unanswered.add(endpoint);
    const timeout = setTimeout(() => controller.abort("timeout"), OVERPASS_PER_MIRROR_TIMEOUT_MS);
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        body,
        headers: overpassHeaders(),
        signal: controller.signal,
        next: { revalidate: cacheSeconds },
      } as RequestInit);
      unanswered.delete(endpoint);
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

    const giveUp = () => {
      if (settled) return;
      settled = true;
      clearTimeout(hedge);
      controllers.forEach((controller) => controller.abort("gave up"));
      reject(new Error(`Overpass lookup ran out of time (${errors.join("; ") || "no answer yet"})`));
    };
    if (signal?.aborted) return giveUp();
    signal?.addEventListener("abort", giveUp, { once: true });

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
  /** A relation's parts, each with its own line when the query asks for `out geom`. */
  members?: Array<{ lat?: number; lon?: number; geometry?: Array<{ lat: number; lon: number } | null> }>;
  tags?: Record<string, string>;
};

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
