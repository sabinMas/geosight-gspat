import { ExploreInitState, LandingUseCase } from "@/types";
import { toLensParam } from "@/lib/lenses";

export const GENERAL_EXPLORATION_PROFILE_ID = "field-research";

export const EXAMPLE_STARTERS: LandingUseCase[] = [
  {
    id: "hiking-rec",
    title: "Hike & Rec",
    description: "Explore trails, terrain, water features, and scenic recreation potential.",
    profileId: "hiking",
    accentColor: "#5be49b",
    icon: "Trees",
    suggestedQuery: "Olympic National Park",
  },
  {
    id: "road-trip",
    title: "Road Trip Planning",
    description: "Use the explore workspace to inspect routes, stops, weather, and nearby places.",
    profileId: "hiking",
    accentColor: "#a78bfa",
    icon: "Route",
    suggestedQuery: "Boise, ID",
  },
  {
    id: "surprise-me",
    title: "Surprise Me",
    description: "Jump to an interesting real-world place and see what GeoSight notices first.",
    profileId: "hiking",
    accentColor: "#53ddff",
    icon: "Globe2",
    suggestedQuery: "Ulaanbaatar, Mongolia",
  },
  {
    id: "general-exploration",
    title: "General Exploration",
    description:
      "Drop a pin anywhere and see the terrain, water, access and hazards around it.",
    profileId: GENERAL_EXPLORATION_PROFILE_ID,
    accentColor: "#00e5ff",
    icon: "Globe2",
    suggestedQuery: "Mount Rainier, WA",
  },
];

export interface LensStarter {
  label: string;
  demo?: boolean;
}

const DEFAULT_LENS_STARTERS: LensStarter[] = [
  { label: "Yosemite Valley, CA", demo: true },
  { label: "Olympic National Park, WA", demo: true },
  { label: "Austin, TX" },
  { label: "Boulder, CO" },
];

const LENS_STARTERS: Record<string, LensStarter[]> = {
  "hunt-planner": [
    { label: "Chinook Pass, WA", demo: true },
    { label: "Bozeman, MT" },
    { label: "Pinedale, WY" },
    { label: "Salmon, ID" },
  ],
  "trail-scout": [
    { label: "Yosemite Valley, CA", demo: true },
    { label: "Olympic National Park, WA", demo: true },
    { label: "Zion National Park, UT" },
    { label: "Glacier National Park, MT" },
  ],
  "general-explore": [
    { label: "Yosemite Valley, CA", demo: true },
    { label: "Olympic National Park, WA" },
    { label: "Austin, TX" },
    { label: "Boulder, CO" },
  ],
};

export function getStartersForLens(lensId: string | null | undefined): LensStarter[] {
  if (!lensId) return DEFAULT_LENS_STARTERS;
  return LENS_STARTERS[lensId] ?? DEFAULT_LENS_STARTERS;
}

export const LANDING_USE_CASES: LandingUseCase[] = EXAMPLE_STARTERS.filter(
  (example) => example.id !== "surprise-me",
);

export function buildExploreHref(init: ExploreInitState) {
  const params = new URLSearchParams();

  if (init.profileId) {
    params.set("profile", toLensParam(init.profileId) ?? init.profileId);
  }
  if (init.locationQuery) {
    params.set("location", init.locationQuery);
  }
  if (init.entrySource) {
    params.set("entrySource", init.entrySource);
  }
  if (init.appMode) {
    params.set("mode", init.appMode);
  }
  if (init.lensId) {
    params.set("lens", init.lensId);
  }
  if (init.lat !== undefined) {
    params.set("lat", String(init.lat));
  }
  if (init.lng !== undefined) {
    params.set("lng", String(init.lng));
  }
  if (init.demoScenarioId) {
    params.set("demo", init.demoScenarioId);
  }

  const query = params.toString();
  return query ? `/explore?${query}` : "/explore";
}
