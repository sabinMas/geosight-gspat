import { NextRequest } from "next/server";
import { GET } from "@/app/api/weather-alerts/route";
import { describeAlertLine, describeAlertTiming, formatAlertClock } from "@/lib/alert-wording";
import { markAlertsUnchecked, mergeFreshAlerts, needsFreshAlerts } from "@/lib/fresh-alerts";
import { describeWeatherAlerts } from "@/lib/geosight-assistant";
import type { GeodataResult, NwsAlertItem } from "@/types";

const NOW = new Date("2027-01-01T22:20:00Z");

function alert(overrides: Partial<NwsAlertItem> = {}): NwsAlertItem {
  return {
    id: "a1",
    event: "Winter Storm Warning",
    severity: "Severe",
    urgency: "Expected",
    areaDesc: "Cascades",
    headline: null,
    effective: "2027-01-01T03:12:00-08:00",
    onset: "2027-01-01T04:00:00-08:00",
    expires: "2027-01-01T20:00:00-08:00",
    ends: "2027-01-02T16:00:00-08:00",
    url: null,
    ...overrides,
  };
}

function brief(alerts: NwsAlertItem[] | null, lastUpdated = "2027-01-01T21:30:00Z", status = alerts ? "live" : "limited") {
  return {
    weatherAlerts: alerts ? { totalAlerts: alerts.length, extremeOrSevere: 0, alerts } : null,
    sources: { weatherAlerts: { status, lastUpdated } },
  } as unknown as GeodataResult;
}

const summary = (alerts: NwsAlertItem[]) => ({ totalAlerts: alerts.length, extremeOrSevere: 0, alerts });

describe("alert times", () => {
  const pacific = () => -480;
  const eastern = () => -300;

  it("uses the spot's clock and says so when the reader's is different", () => {
    expect(formatAlertClock("2027-01-02T16:00:00-08:00", pacific)).toBe("Sat 4:00 PM");
    expect(formatAlertClock("2027-01-02T16:00:00-08:00", eastern)).toBe("Sat 4:00 PM at the spot");
    // Late evening at the spot is already the next day in UTC.
    expect(formatAlertClock("2027-01-01T22:00:00-08:00", pacific)).toBe("Fri 10:00 PM");
  });

  it("does not say in effect before the storm starts", () => {
    const later = alert({ onset: "2027-01-02T22:00:00-08:00", ends: "2027-01-03T16:00:00-08:00" });
    expect(describeAlertTiming(later, NOW)).toMatch(/^starts Sat 10:00 PM.*, until Sun 4:00 PM/);
    expect(describeAlertTiming(alert(), NOW)).toMatch(/^in effect until Sat 4:00 PM/);
    const facts = describeWeatherAlerts(brief([later]), NOW);
    expect(facts).toContain("not started yet");
  });

  it("does not give the message's own lapse time as the end of a later storm", () => {
    const later = alert({ onset: "2027-01-02T22:00:00-08:00", ends: null });
    expect(describeAlertTiming(later, NOW)).not.toContain("until");
  });
});

describe("describeAlertLine", () => {
  it("says when it checked and found none", () => {
    const line = describeAlertLine(brief([]), NOW);
    expect(line).toMatchObject({ kind: "none" });
    expect(JSON.stringify(line)).toMatch(/No National Weather Service alerts as of .*\d:\d\d [AP]M/);
  });

  it("does not let a failed check read as none", () => {
    expect(describeAlertLine(brief(null), NOW)).toMatchObject({ kind: "unchecked" });
    const failedLater = describeAlertLine(markAlertsUnchecked(brief([])), NOW);
    expect(failedLater).toMatchObject({ kind: "unchecked" });
    expect(JSON.stringify(failedLater)).toMatch(/Couldn't check .* There were none as of/);
  });

  it("keeps a known warning on screen when the next check fails", () => {
    expect(describeAlertLine(markAlertsUnchecked(brief([alert()])), NOW)).toMatchObject({
      kind: "active",
      event: "Winter Storm Warning",
    });
  });

  it("names the other alerts", () => {
    const line = describeAlertLine(brief([alert(), alert({ id: "b", event: "Wind Advisory" })]), NOW);
    expect(line).toMatchObject({ others: "Also: Wind Advisory." });
  });

  it("stays quiet outside the US", () => {
    expect(describeAlertLine(brief(null, undefined, "unavailable"), NOW)).toBeNull();
  });
});

describe("mergeFreshAlerts", () => {
  it("adds a warning issued after the brief was cached", () => {
    const merged = mergeFreshAlerts(brief([]), { checkedAt: "2027-01-01T22:19:00Z", summary: summary([alert()]) });
    expect(merged.weatherAlerts?.alerts).toHaveLength(1);
    expect(merged.sources.weatherAlerts.lastUpdated).toBe("2027-01-01T22:19:00Z");
  });

  it("does not replace a newer check with an older one", () => {
    const current = brief([alert()], "2027-01-01T22:19:30Z");
    expect(mergeFreshAlerts(current, { checkedAt: "2027-01-01T22:18:00Z", summary: summary([]) })).toBe(current);
  });

  it("is only asked for US briefs", () => {
    expect(needsFreshAlerts(brief([]))).toBe(true);
    expect(needsFreshAlerts(brief(null))).toBe(true);
    expect(needsFreshAlerts(brief(null, undefined, "unavailable"))).toBe(false);
    expect(needsFreshAlerts(null)).toBe(false);
  });
});

describe("/api/weather-alerts", () => {
  const realFetch = global.fetch;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    global.fetch = realFetch;
  });

  const ask = (query: string) => GET(new NextRequest(`http://localhost/api/weather-alerts${query}`));
  const answer = (body: unknown, status = 200) => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  };

  it("keeps an answer for minutes, not an hour, and sends the start time", async () => {
    answer({ features: [{ id: "x", properties: { event: "Flood Watch", onset: "2027-01-02T10:00:00-08:00" } }] });
    const response = await ask("?lat=47.38&lng=-122.23");
    const seconds = Number(/s-maxage=(\d+)/.exec(response.headers.get("Cache-Control") ?? "")?.[1]);
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThanOrEqual(300);
    expect(response.headers.get("Cache-Control")).not.toContain("stale");
    const body = await response.json();
    expect(body.summary.alerts[0]).toMatchObject({ event: "Flood Watch", onset: "2027-01-02T10:00:00-08:00" });
    expect(Date.parse(body.checkedAt)).not.toBeNaN();
  });

  it.each([
    ["an error", { title: "busy" }, 503],
    ["an answer with no alert list", { title: "odd" }, 200],
  ])("fails, uncached, on %s", async (_name, body, status) => {
    answer(body, status);
    const response = await ask("?lat=47.38&lng=-122.23");
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("turns away bad and non-US coordinates without asking NWS", async () => {
    answer({ features: [] });
    expect((await ask("?lat=999&lng=0")).status).toBe(400);
    expect((await ask("?lat=51.18&lng=-115.57")).status).toBe(404);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
