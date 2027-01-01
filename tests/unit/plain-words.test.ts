import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActiveLocationCard } from "@/components/Explore/ActiveLocationCard";
import { ClimateHistoryCard } from "@/components/Explore/ClimateHistoryCard";
import { describeQuakeEvent } from "@/components/Explore/EarthquakeHistoryCard";
import { HazardCard } from "@/components/Explore/HazardCard";
import { OutdoorFitCard } from "@/components/Explore/OutdoorFitCard";
import { SourceAwarenessCard } from "@/components/Explore/SourceAwarenessCard";
import { TripSummaryCard } from "@/components/Explore/TripSummaryCard";
import { WeatherForecastCard } from "@/components/Explore/WeatherForecastCard";
import { WorkspaceLibrary } from "@/components/Explore/WorkspaceLibrary";
import { WorkspaceToolRail } from "@/components/Explore/WorkspaceToolRail";
import { FactorBreakdown } from "@/components/Scoring/FactorBreakdown";
import { TerrainViewer } from "@/components/Terrain/TerrainViewer";
import { getVisibleCardsForMode } from "@/lib/app-mode";
import { buildLocationTrends } from "@/lib/data-trends";
import { getProfileById } from "@/lib/profiles";
import { calculateProfileScore } from "@/lib/scoring";
import { getWorkspaceCardDefaults, getWorkspaceCardsForProfile } from "@/lib/workspace-cards";
import AppError from "@/app/error";
import { GeoScribeReportPanel } from "@/components/Explore/GeoScribeReportPanel";
import { DataLayers } from "@/components/Globe/DataLayers";
import { briefFixture } from "../playwright/phone-fixtures";

jest.mock("react-markdown", () => ({ __esModule: true, default: () => null }));
jest.mock("remark-gfm", () => ({ __esModule: true, default: () => null }));

const JARGON =
  /analyst|provenance|derived live|direct live|posture|frictionless|heuristic|grounded|grounding|synthesi|workbench|\bshell\b|decision-ready|readout|location bundle|signal coverage|topographic capture/i;

const noop = () => {};

function words(component: unknown, props: Record<string, unknown>) {
  return renderToStaticMarkup(
    createElement(component as ComponentType<Record<string, unknown>>, props),
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
}

function cardsAt(lat: number, lng: number) {
  const brief = briefFixture(lat, lng);
  const geodata = {
    ...brief,
    weatherForecast: [
      {
        date: "2027-01-01",
        dayLabel: "Fri",
        conditionLabel: "Rain",
        weatherCode: 61,
        highTempC: 7,
        lowTempC: 2,
        precipitationMm: 12.7,
        precipitationProbability: 80,
        windSpeedKph: 20,
        uvIndex: 1,
      },
    ],
  };
  const profile = getProfileById("hiking");
  const siteScore = calculateProfileScore(geodata as never, profile);
  return {
    active: words(ActiveLocationCard, {
      geodata,
      loading: false,
      error: null,
      locationName: "Test Pass",
      lat,
      lng,
      profile,
      siteScore,
      onSaveSite: noop,
      onOpenSources: noop,
    }),
    hazard: words(HazardCard, { geodata }),
    outdoor: words(OutdoorFitCard, { geodata }),
    trip: words(TripSummaryCard, { geodata, locationName: "Test Pass" }),
    weather: words(WeatherForecastCard, { geodata }),
    sources: words(SourceAwarenessCard, { geodata }),
    score: words(FactorBreakdown, { score: siteScore, title: "Trail Scout score, part by part" }),
  };
}

describe("computer cards", () => {
  it("use US units in the US", () => {
    const cards = cardsAt(48.72, -120.67);
    expect(cards.active).toContain("6,198 ft");
    expect(cards.active).toContain("39°F");
    expect(cards.active).toContain("Test Creek, 0.7 mi away");
    expect(cards.trip).toContain("7 mph");
    expect(cards.outdoor).toContain("0.7 mi");
    expect(cards.weather).toContain("0.50 in");
    expect(cards.weather).toContain("12 mph");
    for (const text of [cards.active, cards.trip, cards.outdoor, cards.weather, cards.hazard]) {
      expect(text).not.toMatch(/\d ?(km|m|mm|km\/h|°?C)\b/);
    }
  });

  describe.each([
    ["in the US", 48.72, -120.67, /\d ?(km|m|mm|km\/h|°?C)\b/, ["6,198 ft", "0.7 mi", "39°F now", "wind 7 mph, rain or snow 0.08 in"], ["35.6°F", "39.4 in"], "30 mi away"],
    ["elsewhere", 46.55, 7.98, /\d ?(mi|ft|mph|in|°F)\b/, ["1,889 m", "1.2 km", "4°C now", "wind 11 km/h, rain or snow 2 mm"], ["2.0°C", "1000 mm"], "48 km away"],
  ] as const)("the longer looks %s", (_where, lat, lng, otherUnits, nearby, climate, quake) => {
    const brief = briefFixture(lat, lng);

    it("read in the place's own units on the Nearby tab's Analysis view", () => {
      const trends = buildLocationTrends({
        ...brief,
        hazards: { ...brief.hazards, earthquakeCount30d: 2, strongestEarthquakeMagnitude30d: 3, nearestEarthquakeKm: 48 },
        streamGauges: [{ siteNumber: "1", siteName: "Test River", distanceKm: 3, dischargeCfs: 90, drainageAreaSqMi: null }],
      } as never)
        .map((trend) => `${trend.value} ${trend.detail}`)
        .join(" ");
      for (const words of nearby) expect(trends).toContain(words);
      expect(trends).toContain(quake);
      expect(trends).not.toMatch(otherUnits);
    });

    it("read in the place's own units in Weather history and Quake history", () => {
      const summaries = Array.from({ length: 10 }, (_, index) => ({
        year: 2015 + index, avgTempC: 2, maxTempC: 20, minTempC: -10, totalPrecipitationMm: 1_000, precipitationDays: 90,
      }));
      const history = words(ClimateHistoryCard, {
        geodata: { ...brief, climateHistory: { summaries, baselineAvgTempC: 2, recentAvgTempC: 2, trendDirection: "stable" } },
      });
      for (const figure of climate) expect(history).toContain(figure);
      expect(history).not.toMatch(otherUnits);

      const event = { mag: 4.2, depth: 9, distanceKm: 48, time: "2024-06-01T00:00:00Z", place: "Here", lat, lng };
      const units = lng < 0 ? "us" : "metric";
      expect(describeQuakeEvent(event, units, true)).toContain(quake);
      expect(describeQuakeEvent(event, units, true)).not.toMatch(otherUnits);
    });
  });

  it("use metric elsewhere", () => {
    const cards = cardsAt(46.55, 7.98);
    expect(cards.active).toContain("1,889 m");
    expect(cards.active).toContain("4°C");
    expect(cards.weather).toContain("12.7 mm");
    for (const text of [cards.active, cards.trip, cards.outdoor, cards.weather, cards.hazard]) {
      expect(text).not.toMatch(/\d ?(mi|ft|mph|in|°F)\b/);
    }
  });

  it("keep the terrain card to what it does: one slider and what it changes", () => {
    const props = { exaggeration: 1.8, onExaggerationChange: noop };
    const text = words(TerrainViewer, props);
    expect(text).toContain("Hill height on the 3D globe: 1.8 times");
    expect(text).not.toMatch(/intake|grading|presentation|exaggerat/i);
    // "Fly around" belongs to the globe, which has its own button.
    expect(renderToStaticMarkup(createElement(TerrainViewer, props))).not.toContain("<button");
  });

  it("set their columns by the panel they sit in, not by the window", () => {
    const geodata = {
      ...briefFixture(48.72, -120.67),
      hazardAlerts: {
        totalCurrentAlerts: 1, elevatedCurrentAlerts: 0, redCurrentAlerts: 0, orangeCurrentAlerts: 0, nearestAlert: null, featuredAlerts: [],
      },
    };
    for (const card of [HazardCard, SourceAwarenessCard]) {
      const markup = renderToStaticMarkup(createElement(card as unknown as ComponentType<Record<string, unknown>>, { geodata }));
      expect(markup).toContain("@container");
      expect(markup).toMatch(/@md:grid-cols-2/);
      expect(markup).not.toMatch(/[" ](sm|md|lg|xl):grid-cols/);
    }
  });

  it("don't talk like an internal tool", () => {
    for (const [name, text] of Object.entries(cardsAt(48.72, -120.67))) {
      expect([name, text.match(JARGON)?.[0] ?? null]).toEqual([name, null]);
    }
    const rail = words(WorkspaceToolRail, {
      shellMode: "guided",
      viewMode: "board",
      drawingTool: "none",
      snapToGrid: false,
      drawCount: 0,
      exportBusy: false,
      captureMode: false,
      figureTitle: "",
      figureSubtitle: "",
    });
    expect(rail).toMatch(/Tools/);
    expect(rail.match(JARGON)).toBeNull();
  });

  it("go by their plain names in the card list", () => {
    const cards = getVisibleCardsForMode("explorer", getWorkspaceCardsForProfile("hiking")).filter(
      (card) => card.zone === "workspace",
    );
    const text = words(WorkspaceLibrary, {
      cards,
      visibility: getWorkspaceCardDefaults("hiking", "explorer"),
      onToggleCard: noop,
      onOpenCard: noop,
    });
    for (const name of ["How steep is it?", "Fire history", "Why this score", "Where this comes from"]) {
      expect(text).toContain(name);
    }
    expect(text.match(JARGON)?.[0] ?? null).toBeNull();
  });
});

describe("the error page, the report and the globe's layers", () => {
  const INSIDE_WORDS =
    /application|\broute\b|GeoScribe|artifact|diligence|geospatial|overlay|endpoint|basemap|GetCapabilities|rendered|populate|signals/i;
  const layers = { water: true, power: false, roads: true, heatmap: false, buildings: false };
  const report = {
    open: true, locationName: "Harts Pass", loading: false, error: null, markdown: "", mode: null, generatedAt: null,
    sources: [], sourceNotes: [], onClose: noop,
  };

  it.each([
    ["the error page", words(AppError, { error: new Error("x"), reset: noop }), "Try again"],
    ["an empty report", words(GeoScribeReportPanel, report), "No report yet"],
    ["a report that failed", words(GeoScribeReportPanel, { ...report, error: "Couldn't write it." }), "Couldn't write the report"],
    ["a finished report", words(GeoScribeReportPanel, { ...report, markdown: "Hi", mode: "live" }), "Copy"],
    ["the layers", words(DataLayers, { open: true, layers, onChange: noop, importedLayers: [] }), "More maps"],
  ])("say it plainly: %s", (_name, text, expected) => {
    expect(text).toContain(expected);
    expect(text.match(INSIDE_WORDS)?.[0]).toBeUndefined();
  });

  it("keep the legend and the smaller window's bar plain too", () => {
    const source = (file: string) => readFileSync(join(process.cwd(), "src/components", file), "utf8");
    expect(source("Globe/LegendPanel.tsx")).not.toMatch(/Map Services|GeoSight [Oo]verlays|populate the legend/);
    expect(source("Explore/AnalysisOverviewBanner.tsx")).not.toMatch(/primary signals|trust signals|proxy-estimated/);
  });
});
