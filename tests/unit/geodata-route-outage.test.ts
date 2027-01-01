/**
 * The brief must still answer when every live source is down: a 200 with
 * empty sections marked unavailable, never a 500 or a hang.
 */
import { NextRequest } from "next/server";

// turf's DBSCAN clustering (unused here) pulls in ESM-only packages that
// jest's CommonJS runtime can't load.
jest.mock("@turf/clusters-dbscan", () => ({ clustersDbscan: jest.fn() }));
jest.mock("@sentry/nextjs", () => ({ captureException: jest.fn() }));
jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  // after() needs a live request scope; run the callback inline in tests.
  return { ...actual, after: (callback: () => unknown) => void callback() };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { GET } = require("@/app/api/geodata/route") as typeof import("@/app/api/geodata/route");

type Mode = "reject" | "503" | "html";

function installFetch(mode: Mode) {
  global.fetch = jest.fn(async () => {
    if (mode === "reject") throw new Error("network down");
    if (mode === "503") return new Response("Service Unavailable", { status: 503 });
    return new Response("<html>maintenance</html>", {
      status: 200,
      headers: { "Content-Type": "text/html" },
    });
  }) as typeof fetch;
}

const spots: Array<[string, number, number]> = [
  ["Chinook Pass, WA", 46.87, -121.52],
  ["Banff, AB", 51.18, -115.57],
  ["Cusco, Peru", -13.53, -71.97],
];

describe("/api/geodata when every source is down", () => {
  const realFetch = global.fetch;
  const savedEnv = { ...process.env };

  beforeAll(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterAll(() => {
    global.fetch = realFetch;
    process.env = savedEnv;
    jest.restoreAllMocks();
  });

  it.each(
    spots.flatMap(([name, lat, lng]) =>
      (["reject", "503", "html"] as Mode[]).map((mode) => [name, lat, lng, mode] as const),
    ),
  )("%s with upstreams answering %s still returns a brief", async (_name, lat, lng, mode) => {
    installFetch(mode);
    const request = new NextRequest(`http://localhost:3000/api/geodata?lat=${lat}&lng=${lng}`, {
      headers: { "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 200)}` },
    });

    const started = Date.now();
    const response = await GET(request);
    const elapsed = Date.now() - started;
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(Array.isArray(body.weatherForecast)).toBe(true);
    expect(body.sources).toBeDefined();
    // Nothing can be "live" when no upstream answered.
    const liveSources = Object.entries(body.sources as Record<string, { status: string }>)
      .filter(([, meta]) => meta.status === "live")
      .map(([key]) => key);
    expect(liveSources).toEqual([]);
    // In the US, missing river flow and groundwater read as unknown, not as none.
    const inUs = lat === 46.87;
    expect(body.usGaugesUnanswered).toBe(inUs);
    expect(body.sources.water.confidence.includes("didn't answer")).toBe(inUs);
    expect(Boolean(body.groundwater.unanswered)).toBe(inUs);
    // Failures are fast; nothing should wait out the 10 s budget.
    expect(elapsed).toBeLessThan(8_000);
  }, 20_000);
});
