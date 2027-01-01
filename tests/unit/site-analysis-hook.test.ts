import { runHook } from "./hook-harness";
import { useSiteAnalysis } from "@/hooks/useSiteAnalysis";
import { fetchLandStatus } from "@/lib/land-status";
import { fetchLidarTerrain, type LidarResult } from "@/lib/lidar-terrain";
import { getProfileById } from "@/lib/profiles";
import type { Coordinates, GeodataResult, NwsAlertItem } from "@/types";

jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());
jest.mock("@/lib/scoring", () => ({ calculateProfileScore: () => null }));
jest.mock("@/lib/lidar-terrain", () => ({ ...jest.requireActual("@/lib/lidar-terrain"), fetchLidarTerrain: jest.fn() }));
jest.mock("@/lib/land-status", () => ({ ...jest.requireActual("@/lib/land-status"), fetchLandStatus: jest.fn() }));

const lidar = jest.mocked(fetchLidarTerrain);
const land = jest.mocked(fetchLandStatus);

/** What the page listens to, so the test can drop the signal. */
function fakePage() {
  const listeners = new Map<string, Set<() => void>>();
  const on = (name: string, fn: () => void) => listeners.set(name, (listeners.get(name) ?? new Set()).add(fn));
  const off = (name: string, fn: () => void) => listeners.get(name)?.delete(fn);
  const navigator = { onLine: true };
  Object.assign(globalThis, {
    window: { addEventListener: on, removeEventListener: off, setInterval: () => 0, clearInterval: () => undefined },
    document: { visibilityState: "visible", addEventListener: on, removeEventListener: off },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: navigator });
  return (online: boolean) => {
    navigator.onLine = online;
    listeners.get(online ? "online" : "offline")?.forEach((fn) => fn());
  };
}

const warning: NwsAlertItem = {
  id: "a", event: "Flash Flood Warning", severity: "Severe", urgency: "Immediate", areaDesc: "Kittitas",
  headline: null, effective: null, onset: null, expires: "2027-01-02T12:00:00Z", ends: null, url: null,
};

function serverBrief(lat: number, lng: number) {
  return {
    coordinates: { lat, lng },
    weatherAlerts: { totalAlerts: 0, extremeOrSevere: 0, alerts: [] },
    weatherForecast: [{ date: "2027-01-02" }],
    climate: { currentTempC: 3 },
    fieldAccess: {},
    terrainDerivatives: null,
    sources: {
      weatherAlerts: { status: "live", lastUpdated: "2027-01-02T03:20:00Z" },
      climate: { status: "live", lastUpdated: "2027-01-02T03:20:00Z" },
    },
  } as unknown as GeodataResult;
}

const profile = getProfileById("field-research");
const open = (coords: Coordinates) => runHook((spot: Coordinates) => useSiteAnalysis(spot, profile), coords);

describe("useSiteAnalysis", () => {
  const realFetch = global.fetch;
  let warn: jest.SpyInstance;
  let setOnline: (online: boolean) => void;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.useFakeTimers({ doNotFake: ["setTimeout", "clearTimeout"], now: new Date("2027-01-02T04:10:00Z") });
    setOnline = fakePage();
    lidar.mockReset().mockResolvedValue({ status: "none" });
    land.mockReset().mockRejectedValue(new Error("down"));
    // The brief is the server's hour-old copy, and the alert check is always fresh.
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const body = url.pathname.endsWith("weather-alerts")
        ? { checkedAt: new Date().toISOString(), summary: { totalAlerts: 1, extremeOrSevere: 1, alerts: [warning] } }
        : serverBrief(Number(url.searchParams.get("lat")), Number(url.searchParams.get("lng")));
      return { ok: true, status: 200, json: async () => body } as Response;
    }) as typeof fetch;
  });
  afterEach(() => {
    jest.useRealTimers();
    warn.mockRestore();
    global.fetch = realFetch;
    for (const name of ["window", "document"]) Reflect.deleteProperty(globalThis, name);
  });

  const alertsOn = (view: ReturnType<typeof open>) =>
    view.result.geodata?.weatherAlerts?.alerts.map((alert) => alert.event);

  it("keeps a live warning when the signal drops and the hour-old brief comes back", async () => {
    const view = open({ lat: 47.2, lng: -121.1 });
    await view.flush();
    expect(alertsOn(view)).toEqual(["Flash Flood Warning"]);

    setOnline(false);
    await view.flush();
    jest.setSystemTime(new Date("2027-01-02T04:13:00Z"));
    setOnline(true);
    // The alert check answers before the brief does.
    const answer = jest.mocked(global.fetch).getMockImplementation()!;
    let sendBrief = () => {};
    const held = new Promise<void>((resolve) => (sendBrief = resolve));
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      if (String(input).includes("/api/geodata")) await held;
      return answer(input, init);
    });
    await view.flush();
    sendBrief();
    await view.flush();
    expect(alertsOn(view)).toEqual(["Flash Flood Warning"]);
  });

  it("isn't stuck on checking when the last spot's slow LiDAR check fails late", async () => {
    const first = { lat: 47.3, lng: -121.3 };
    const second = { lat: 47.5, lng: -121.5 };
    let failFirst: (result: LidarResult) => void = () => {};
    lidar.mockImplementationOnce(() => new Promise((resolve) => (failFirst = resolve)));
    lidar.mockResolvedValue({ status: "failed" });

    const view = open(first);
    await view.flush();
    expect(view.result.lidarCheck).toBe("checking");
    await view.show(second);
    expect(view.result.lidarCheck).toBe("failed");
    expect(view.result.landCheck).toBe("failed");

    failFirst({ status: "failed" });
    await view.flush();
    expect(view.result.lidarCheck).toBe("failed");
    // Going back asks again instead of waiting for good.
    await view.show(first);
    expect(view.result.lidarCheck).toBe("failed");
    expect(lidar).toHaveBeenCalledTimes(3);
  });

  it("asks again after a trip abroad, where there is no LiDAR check", async () => {
    const home = { lat: 47.6, lng: -121.6 };
    let fail: (result: LidarResult) => void = () => {};
    lidar.mockImplementationOnce(() => new Promise((resolve) => (fail = resolve)));
    lidar.mockResolvedValue({ status: "failed" });
    const view = open(home);
    await view.flush();
    await view.show({ lat: 46.5, lng: 8 });
    fail({ status: "failed" });
    await view.flush();
    await view.show(home);
    expect(view.result.lidarCheck).toBe("failed");
  });
});
