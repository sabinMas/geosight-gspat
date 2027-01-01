import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActiveLocationCard } from "@/components/Explore/ActiveLocationCard";
import { AnalysisOverviewBanner } from "@/components/Explore/AnalysisOverviewBanner";
import { getProfileById } from "@/lib/profiles";
import { calculateProfileScore } from "@/lib/scoring";
import type { GeodataResult, NwsAlertItem } from "@/types";
import { briefFixture } from "../playwright/phone-fixtures";

jest.mock("react-markdown", () => ({ __esModule: true, default: () => null }));
jest.mock("remark-gfm", () => ({ __esModule: true, default: () => null }));

const noop = () => undefined;
const spot = { lat: 48.72, lng: -120.67 };
const profile = getProfileById("field-research");

function brief(patch: object = {}): GeodataResult {
  return { ...briefFixture(spot.lat, spot.lng), ...patch } as unknown as GeodataResult;
}

const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

function firstCard(geodata: GeodataResult, more: { error?: string; savedBriefAt?: number } = {}) {
  return text(
    renderToStaticMarkup(
      createElement(ActiveLocationCard, {
        geodata, loading: false, error: null, locationName: "Harts Pass", ...spot, profile,
        siteScore: calculateProfileScore(geodata, profile), onSaveSite: noop, onOpenSources: noop, ...more,
      }),
    ),
  );
}

describe("the first card on a computer", () => {
  const warning: NwsAlertItem = {
    id: "a", event: "Flash Flood Warning", severity: "Severe", urgency: "Immediate", areaDesc: "Okanogan", headline: null,
    effective: null, onset: null, expires: null, ends: new Date(Date.now() + 3_600_000).toISOString(), url: null,
  };
  const alerts = (items: NwsAlertItem[]) => ({ weatherAlerts: { totalAlerts: items.length, extremeOrSevere: 0, alerts: items } });

  it("starts with a live weather warning", () => {
    const words = firstCard(brief(alerts([warning])));
    expect(words).toMatch(/Flash Flood Warning in effect until .* National Weather Service, as of /);
    expect(words.indexOf("Flash Flood Warning")).toBeLessThan(words.indexOf("Live data"));
  });

  it("says when the warnings couldn't be checked, and leaves out the all-clear", () => {
    const sources = { ...brief().sources, weatherAlerts: { ...brief().sources.weatherAlerts, status: "limited" } };
    expect(firstCard(brief({ weatherAlerts: null, sources }))).toContain("Couldn't check National Weather Service alerts just now.");
    expect(firstCard(brief(alerts([])))).not.toContain("National Weather Service");
  });

  it("says first that a brief is an old saved one, and never calls it live", () => {
    const saved = {
      error: "You're offline. Showing the brief saved 3 days ago.",
      savedBriefAt: Date.now() - 3 * 86_400_000,
    };
    const words = firstCard(brief(alerts([warning])), saved);
    expect(words.indexOf("saved 3 days ago")).toBeGreaterThan(0);
    expect(words.indexOf("saved 3 days ago")).toBeLessThan(words.indexOf("Flash Flood Warning"));
    expect(words.match(/saved 3 days ago/g)).toHaveLength(1);
    expect(words).not.toMatch(/Live data|Couldn't get live data|Most sources answered/);
    expect(words).toContain("sources answered when this was saved");
  });

  it("doesn't tick off an old saved brief in the bar of a smaller window", () => {
    const geodata = brief();
    const bar = (saved: boolean) =>
      renderToStaticMarkup(
        createElement(AnalysisOverviewBanner, {
          compact: true, geodata, score: calculateProfileScore(geodata, profile), profile, locationName: "Harts Pass",
          loading: false, error: null, saved, onOpenFactorBreakdown: noop, onOpenSources: noop,
        }),
      );
    expect(bar(false)).toContain("Most sources answered");
    expect(bar(true)).toContain("Saved readings, couldn&#x27;t refresh");
  });
});
