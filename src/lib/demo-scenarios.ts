import type { WorkspaceCardId } from "@/types";

export interface DemoStep {
  title: string;
  message: string;
  /** What to say instead on a phone, where the controls differ. */
  phoneMessage?: string;
  /** Leave this step out on the other kind of screen. */
  only?: "computer" | "phone";
  cardId?: WorkspaceCardId;
  targetId?: string;
  /** Split the map into forest and bare earth while this step shows. */
  forestSwipe?: boolean;
}

export interface DemoScenario {
  id: string;
  label: string;
  tagline: string;
  icon: string;
  lat: number;
  lng: number;
  profileId?: string;
  lensId?: string;
  appMode: "explorer" | "pro";
  locationName: string;
  steps: DemoStep[];
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "franklin",
    label: "Franklin ghost town",
    tagline: "See the ground under the trees at an old coal town near Black Diamond, WA",
    icon: "⛏️",
    lat: 47.3031,
    lng: -121.9711,
    lensId: "general-explore",
    appMode: "explorer",
    locationName: "Franklin, Green River Gorge, WA",
    steps: [
      {
        title: "Franklin, Green River Gorge, WA",
        message:
          "Franklin was a coal town of about 1,000 people from the 1880s. Most of the mining had stopped by 1919, and the townsite is now under second-growth forest near Black Diamond.",
        targetId: "demo-globe",
      },
      {
        title: "Forest vs bare earth",
        message:
          "The map is split: satellite on the left, bare earth on the right. Drag the divider across the gorge. USGS LiDAR removes the trees, so grades, cuts and flat ground show as shapes you can't see from above.",
        forestSwipe: true,
        targetId: "demo-globe",
      },
      {
        title: "How old is this picture?",
        message:
          "LiDAR is flown once every several years. On the 2D map, Map layers says how fine the LiDAR at your spot is and the year it was flown, when USGS lists it.",
        targetId: "demo-globe",
      },
      {
        title: "See the rise and fall",
        message:
          "The elevation profile shows how the ground rises and falls across this area, sampled from USGS elevation.",
        only: "computer",
        cardId: "elevation-profile",
        targetId: "demo-panel",
      },
      {
        title: "Look, don't dig",
        message:
          "A shape in the LiDAR is a terrain feature, not a confirmed site. Historic places like Franklin are protected: stay on the trail, take photos and leave everything where it is.",
      },
    ],
  },
  {
    id: "trail-scout",
    label: "Trail Scout",
    tagline: "Planning a hike in Yosemite Valley, CA",
    icon: "🥾",
    lat: 37.8651,
    lng: -119.5383,
    lensId: "trail-scout",
    appMode: "explorer",
    locationName: "Yosemite Valley, CA",
    steps: [
      {
        title: "Trail Scout, Yosemite Valley, CA",
        message:
          "Trail looks at terrain, access, elevation and current conditions for a day on the trail.",
        targetId: "demo-globe",
      },
      {
        title: "3D terrain",
        message:
          "Look around the valley on the 3D globe, or switch to the 2D map for public land and walking time. Both carry the LiDAR layers.",
        phoneMessage:
          "Tap 3D to look around the valley on the globe, or 2D for the flat map. On the 2D map, Map layers has LiDAR, public land and walking time.",
        targetId: "demo-globe",
      },
      {
        title: "Trails nearby",
        message:
          "Results lists trails mapped in OpenStreetMap near the spot and how far away they are. When the live map is busy the list stays empty and says so.",
        only: "computer",
        cardId: "results",
        targetId: "demo-panel",
      },
      {
        title: "Places nearby",
        message: "The buttons above the list switch it to hikes, landmarks or restaurants.",
        only: "computer",
        cardId: "results",
        targetId: "demo-nearby",
      },
      {
        title: "Getting in",
        message:
          "Pull up the brief at the bottom. On its Trail tab you get the forecast, the nearest mapped trail, road and water, and how many trailheads are close by.",
        only: "phone",
      },
    ],
  },
];

/** The steps for this kind of screen, worded for it. */
export function demoStepsFor(scenario: DemoScenario, phone: boolean): DemoStep[] {
  return scenario.steps
    .filter((step) => !step.only || step.only === (phone ? "phone" : "computer"))
    .map((step) => (phone && step.phoneMessage ? { ...step, message: step.phoneMessage } : step));
}
