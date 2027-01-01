/** How long the brief takes when one source hangs, on a pretend clock. */
import { NextRequest } from "next/server";
import { settleUntil } from "@/lib/deadline";
import { decideGeodataCachePolicy } from "@/lib/geodata-cache-policy";

jest.mock("@turf/clusters-dbscan", () => ({ clustersDbscan: jest.fn() }));
jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));
const afterwards: Array<() => unknown> = [];
jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  return { ...actual, after: (callback: () => unknown) => void afterwards.push(callback) };
});
const mockSaved = jest.fn(async () => undefined);
jest.mock("@/lib/user-storage", () => ({
  getGeodataCache: async () => null,
  setGeodataCache: (...args: unknown[]) => mockSaved(...(args as [])),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GET } = require("@/app/api/geodata/route") as typeof import("@/app/api/geodata/route");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const COUNT_ANSWERS = Array.from({ length: 11 }, () => ({ type: "count", id: 0, tags: { total: "3" } }));
let asked: Array<{ url: string; at: number }> = [];

/** Everything refuses at once, except the map, the forecast and whatever `special` answers. */
function installFetch(special: (url: string) => Promise<Response> | undefined) {
  asked = [];
  const started = Date.now();
  global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, at: Date.now() - started });
    const answer = special(url);
    if (answer) {
      return Promise.race([
        answer,
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
      ]);
    }
    if (url.includes("interpreter")) return Promise.resolve(json({ elements: COUNT_ANSWERS }));
    if (url.includes("api.open-meteo.com/v1/forecast")) {
      return Promise.resolve(
        json({ current: { temperature_2m: 12 }, daily: { time: ["2027-01-01"], temperature_2m_max: [14] } }),
      );
    }
    return Promise.resolve(json({}, 404));
  }) as typeof fetch;
}

const never = () => new Promise<Response>(() => undefined);
const inMs = (ms: number, make: () => Response) =>
  new Promise<Response>((resolve) => setTimeout(() => resolve(make()), ms));

/** Runs the route on the pretend clock and says how long it took. */
async function timeBrief(lat: number, lng: number) {
  const started = Date.now();
  let took = -1;
  const pending = GET(new NextRequest(`http://localhost/api/geodata?lat=${lat}&lng=${lng}`)).then((response) => {
    took = Date.now() - started;
    return response;
  });
  for (let i = 0; i < 400 && took < 0; i += 1) await jest.advanceTimersByTimeAsync(50);
  const response = await pending;
  return { took, response, body: await response.json() };
}

const realFetch = global.fetch;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  afterwards.length = 0;
  mockSaved.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  global.fetch = realFetch;
});

describe("how long the brief waits", () => {
  it("sends the brief after 5 seconds when only a desktop card's source hangs", async () => {
    installFetch((url) => (url.includes("power.larc.nasa.gov") ? never() : undefined));
    const { took, response, body } = await timeBrief(29.76, -95.37);
    expect(took).toBeLessThanOrEqual(5_100);
    expect(body.solarResource).toBeNull();
    expect(body.sources.solarResource.status).not.toBe("live");
    expect(body.weatherForecast).toHaveLength(1);
    expect(body.amenities.parkCount).toBe(3);
    // Kept for a minute only, because a fuller one is on its way.
    expect(response.headers.get("Cache-Control")).toBe("public, s-maxage=60");
    expect(response.headers.get("X-Geodata-Missing")).toContain("solar resource");
    expect(mockSaved).not.toHaveBeenCalled();
  }, 30_000);

  it("saves the brief with the slow card in it once that source answers", async () => {
    const solar = { properties: { parameter: { ALLSKY_SFC_SW_DWN: { ANN: 4.8 }, ALLSKY_KT: { ANN: 0.5 } } } };
    installFetch((url) => {
      if (url.includes("power.larc.nasa.gov")) return inMs(7_000, () => json(solar));
      // The rest of the core sources answer, so the brief is worth keeping.
      if (url.includes("epqs")) return Promise.resolve(json({ value: 12 }));
      if (url.includes("opentopodata")) {
        return Promise.resolve(json({ results: Array.from({ length: 9 }, () => ({ elevation: 12 })) }));
      }
      if (url.includes("earthquake.usgs.gov/fdsnws")) return Promise.resolve(json({ features: [] }));
      if (url.includes("hazards.fema.gov")) return Promise.resolve(json({ features: [] }));
      return undefined;
    });
    const { took, body } = await timeBrief(29.76, -95.37);
    expect(took).toBeLessThanOrEqual(5_100);
    expect(body.solarResource).toBeNull();
    const saving = Promise.all(afterwards.map((callback) => callback()));
    await jest.advanceTimersByTimeAsync(6_000);
    await saving;
    expect(mockSaved).toHaveBeenCalledTimes(1);
    const [lat, , saved, ttl] = mockSaved.mock.calls[0] as unknown as [number, number, typeof body, number];
    expect(lat).toBe(29.76);
    expect(saved.solarResource.annualGhiKwhM2Day).toBe(4.8);
    expect(ttl).toBeGreaterThanOrEqual(600);
  }, 30_000);

  it("still waits for what the phone shows, and lets the cards use that time", async () => {
    const solar = { properties: { parameter: { ALLSKY_SFC_SW_DWN: { ANN: 4.8 } } } };
    installFetch((url) => {
      if (url.includes("earthquake.usgs.gov/fdsnws/event")) return inMs(6_500, () => json({ features: [] }));
      if (url.includes("power.larc.nasa.gov")) return inMs(6_000, () => json(solar));
      return undefined;
    });
    const { body } = await timeBrief(29.76, -95.37);
    expect(body.solarResource.annualGhiKwhM2Day).toBe(4.8);
  }, 30_000);

  it("gives up on OpenStreetMap after 8 seconds", async () => {
    installFetch((url) => (url.includes("interpreter") ? never() : undefined));
    const { took, body } = await timeBrief(29.76, -95.37);
    expect(took).toBeLessThanOrEqual(8_100);
    // Not checked is not the same as none.
    expect(body.amenities.trailheadCount).toBeNull();
    expect(body.landClassification).toEqual([]);
  }, 30_000);

  it("asks Eurostat as soon as the country is known, not after the slowest source", async () => {
    installFetch((url) => {
      if (url.includes("nominatim")) {
        return Promise.resolve(json({ address: { country: "France", country_code: "fr" } }));
      }
      return url.includes("interpreter") ? never() : undefined;
    });
    const { took } = await timeBrief(45.9, 6.87);
    const broadband = asked.filter(({ url }) => url.includes("isoc_ci_it_h"));
    expect(broadband.length).toBeGreaterThan(0);
    expect(broadband[0].at).toBeLessThan(1_000);
    expect(took).toBeLessThanOrEqual(8_100);
  }, 30_000);
});

describe("settleUntil", () => {
  it("keeps what finished and lists what didn't", async () => {
    const { results, late } = await settleUntil(
      { quick: Promise.resolve(1), broken: Promise.reject(new Error("no")), slow: new Promise<number>(() => undefined) },
      new Promise((resolve) => setImmediate(resolve)),
    );
    expect(results.quick).toEqual({ status: "fulfilled", value: 1 });
    expect(results.broken.status).toBe("rejected");
    expect(results.slow.status).toBe("rejected");
    expect(late).toEqual(["slow"]);
  });
});

describe("caching a brief whose cards are still loading", () => {
  it("never keeps it for the hour, and never saves it over the fuller one", () => {
    const policy = decideGeodataCachePolicy({ hasWeather: true, failedCoreSources: [], lateSources: ["solar resource"] });
    expect(policy).toMatchObject({ redisTtlSeconds: 0, cacheControl: "public, s-maxage=60", level: "partial" });
  });
});
