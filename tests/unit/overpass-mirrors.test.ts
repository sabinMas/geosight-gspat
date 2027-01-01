import {
  fetchOverpass,
  overpassEndpoints,
  parseOverpassJson,
  regionalOverpassEndpoint,
} from "@/lib/overpass";

const SEATTLE = { lat: 47.6, lng: -122.3 };
const OVERPASS_ENDPOINTS = overpassEndpoints(SEATTLE);

function okResponse(tag: string) {
  return new Response(JSON.stringify({ elements: [{ id: 1, type: "node", tags: { from: tag } }] }), {
    status: 200,
  });
}

function delayed<T>(ms: number, value: () => T, signal?: AbortSignal | null): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(value()), ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error("aborted"));
    });
  });
}

describe("fetchOverpass", () => {
  beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it("uses the main mirror when it answers quickly", async () => {
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(url));
      return delayed(5, () => okResponse(String(url)), init?.signal);
    });
    const json = await fetchOverpass("[out:json];node(1);out;", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 50 });
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[0]);
    expect(calls).toEqual([OVERPASS_ENDPOINTS[0]]);
  });

  it("starts the next mirror when the first is slow and keeps the faster answer", async () => {
    const aborted: string[] = [];
    const fetchImpl = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => aborted.push(String(url)));
      const wait = String(url) === OVERPASS_ENDPOINTS[0] ? 500 : 5;
      return delayed(wait, () => okResponse(String(url)), init?.signal);
    });
    const json = await fetchOverpass("q", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 20 });
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[1]);
    expect(aborted).toContain(OVERPASS_ENDPOINTS[0]);
  });

  it("moves on at once when a server refuses, without waiting for the hedge", async () => {
    const fetchImpl = jest.fn(async (url: RequestInfo | URL) =>
      String(url) === OVERPASS_ENDPOINTS[0]
        ? new Response("busy", { status: 504 })
        : okResponse(String(url)),
    );
    const started = Date.now();
    const json = await fetchOverpass("q", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 5_000 });
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[1]);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("tries the first server once more when the others are busy too, after a wait", async () => {
    let calls = 0;
    const started = Date.now();
    const fetchImpl = jest.fn(async (url: RequestInfo | URL) => {
      calls += 1;
      return calls < 4 ? new Response("busy", { status: 504 }) : okResponse(String(url));
    });
    const json = await fetchOverpass("q", 60, {
      near: SEATTLE,
      patient: true,
      fetchImpl: fetchImpl as typeof fetch,
      hedgeMs: 5_000,
      sameServerWaitMs: 80,
    });
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[0]);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(Date.now() - started).toBeGreaterThan(75);
  });

  it("never has the same query open twice at one server", async () => {
    let open = 0;
    let most = 0;
    const fetchImpl = jest.fn((url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) !== OVERPASS_ENDPOINTS[0]) return Promise.resolve(new Response("busy", { status: 504 }));
      most = Math.max(most, ++open);
      // Silent until it's told to stop.
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          open -= 1;
          reject(new Error("aborted"));
        });
      });
    });
    await expect(
      fetchOverpass("q", 60, {
        near: SEATTLE,
        patient: true,
        signal: AbortSignal.timeout(150),
        fetchImpl: fetchImpl as typeof fetch,
        hedgeMs: 5,
        sameServerWaitMs: 40,
      }),
    ).rejects.toThrow(/dresel\.systems: HTTP 504.*private\.coffee: still working on the first try/);
    expect(most).toBe(1);
    expect(open).toBe(0);
  });

  it("sends the query form-encoded with an identifying User-Agent", async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen = init;
      return okResponse("x");
    });
    await fetchOverpass("[out:json];", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 50 });
    expect(seen?.body).toBe(`data=${encodeURIComponent("[out:json];")}`);
    expect((seen?.headers as Record<string, string>)["User-Agent"]).toMatch(/GeoSight/);
  });

  it("names every mirror's failure when all fail", async () => {
    const fetchImpl = jest.fn(async () => new Response("busy", { status: 429 }));
    await expect(fetchOverpass("q", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 1 })).rejects.toThrow(
      /private\.coffee: HTTP 429.*dresel\.systems: HTTP 429/,
    );
    expect(console.warn).toHaveBeenCalled();
  });

  it("skips a mirror that answers 200 with an error page and uses the next one", async () => {
    const errorPage =
      '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE html><html><body><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::rate_limited. Please check /api/status for the quota of your IP address.</p></body></html>';
    const fetchImpl = jest.fn(async (url: RequestInfo | URL) =>
      String(url) === OVERPASS_ENDPOINTS[0]
        ? new Response(errorPage, { status: 200 })
        : okResponse(String(url)),
    );
    const json = await fetchOverpass("q", 60, { near: SEATTLE, fetchImpl: fetchImpl as typeof fetch, hedgeMs: 5 });
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[1]);
  });
});

describe("overpassEndpoints", () => {
  it("never asks overpass-api.de, which is not for websites and apps", () => {
    for (const near of [SEATTLE, { lat: -33.4, lng: -70.6 }, { lat: 48.8, lng: 2.3 }, { lat: 8, lng: 20 }, null]) {
      expect(overpassEndpoints(near).join(" ")).not.toContain("overpass-api.de");
    }
  });

  it.each([
    ["Seattle", 47.6, -122.3, "/api-na/"],
    ["Hope, BC", 49.38, -121.44, "/api-na/"],
    ["Mexico City", 19.4, -99.1, "/api-na/"],
    ["Santiago", -33.4, -70.6, "/api-sa/"],
    ["Paris", 48.85, 2.35, "/systems/api/"],
  ])("uses the regional server for %s", (_name, lat, lng, part) => {
    expect(regionalOverpassEndpoint({ lat, lng })?.replace("ovp.dresel.systems", "systems")).toContain(part);
  });

  it.each([
    ["Honolulu", 21.3, -157.8],
    ["Bermuda", 32.3, -64.8],
    ["Havana", 23.1, -82.4],
    ["Guatemala City", 14.6, -90.5],
    ["Panama City", 9.0, -79.5],
    ["Tunis", 36.8, 10.2],
    ["Istanbul", 41.0, 29.0],
    ["Central African Republic", 8, 20],
  ])("does not use a regional server for %s, which it may not hold", (_name, lat, lng) => {
    expect(regionalOverpassEndpoint({ lat, lng })).toBeNull();
  });
});

describe("parseOverpassJson", () => {
  it("pulls the reason out of an error page", () => {
    expect(() =>
      parseOverpassJson('<?xml version="1.0"?><html><p><strong>Error</strong>: runtime error: Query timed out</p></html>'),
    ).toThrow(/not JSON: runtime error: Query timed out/);
  });

  it("rejects a JSON answer that says the query ran out of time", () => {
    expect(() =>
      parseOverpassJson(JSON.stringify({ elements: [], remark: "runtime error: Query timed out in \"query\" at line 3 after 16 seconds." })),
    ).toThrow(/remark: runtime error/);
  });
});
