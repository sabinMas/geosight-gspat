import { fetchOverpass, OVERPASS_ENDPOINTS, parseOverpassJson } from "@/lib/overpass";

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
    const json = await fetchOverpass("[out:json];node(1);out;", 60, fetchImpl as typeof fetch, 50);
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
    const json = await fetchOverpass("q", 60, fetchImpl as typeof fetch, 20);
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[1]);
    expect(aborted).toContain(OVERPASS_ENDPOINTS[0]);
  });

  it("sends the query form-encoded with an identifying User-Agent", async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen = init;
      return okResponse("x");
    });
    await fetchOverpass("[out:json];", 60, fetchImpl as typeof fetch, 50);
    expect(seen?.body).toBe(`data=${encodeURIComponent("[out:json];")}`);
    expect((seen?.headers as Record<string, string>)["User-Agent"]).toMatch(/GeoSight/);
  });

  it("names every mirror's failure when all fail", async () => {
    const fetchImpl = jest.fn(async () => new Response("busy", { status: 429 }));
    await expect(fetchOverpass("q", 60, fetchImpl as typeof fetch, 1)).rejects.toThrow(
      /overpass-api\.de: HTTP 429.*private\.coffee/,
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
    const json = await fetchOverpass("q", 60, fetchImpl as typeof fetch, 5);
    expect(json.elements?.[0].tags?.from).toBe(OVERPASS_ENDPOINTS[1]);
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
