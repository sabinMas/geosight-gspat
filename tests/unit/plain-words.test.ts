import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActiveLocationCard } from "@/components/Explore/ActiveLocationCard";
import { HazardCard } from "@/components/Explore/HazardCard";
import { OutdoorFitCard } from "@/components/Explore/OutdoorFitCard";
import { SourceAwarenessCard } from "@/components/Explore/SourceAwarenessCard";
import { TripSummaryCard } from "@/components/Explore/TripSummaryCard";
import { WeatherForecastCard } from "@/components/Explore/WeatherForecastCard";
import { WorkspaceLibrary } from "@/components/Explore/WorkspaceLibrary";
import { WorkspaceToolRail } from "@/components/Explore/WorkspaceToolRail";
import { FactorBreakdown } from "@/components/Scoring/FactorBreakdown";
import { getVisibleCardsForMode } from "@/lib/app-mode";
import { getProfileById } from "@/lib/profiles";
import { calculateProfileScore } from "@/lib/scoring";
import { getWorkspaceCardDefaults, getWorkspaceCardsForProfile } from "@/lib/workspace-cards";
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

  it("use metric elsewhere", () => {
    const cards = cardsAt(46.55, 7.98);
    expect(cards.active).toContain("1,889 m");
    expect(cards.active).toContain("4°C");
    expect(cards.weather).toContain("12.7 mm");
    for (const text of [cards.active, cards.trip, cards.outdoor, cards.weather, cards.hazard]) {
      expect(text).not.toMatch(/\d ?(mi|ft|mph|in|°F)\b/);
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
