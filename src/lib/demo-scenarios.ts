import type { WorkspaceCardId } from "@/types";

export interface DemoStep {
  title: string;
  message: string;
  cardId?: WorkspaceCardId;
  targetId?: string;
  duration: number;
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
        duration: 6000,
      },
      {
        title: "Forest vs bare earth",
        message:
          "Open Map layers and turn on Forest vs bare earth, then drag the divider. USGS 1 m LiDAR removes the trees, so grades, cuts and flat ground show as shapes you can't see from above.",
        targetId: "demo-globe",
        duration: 7000,
      },
      {
        title: "Survey year on every layer",
        message:
          "Each LiDAR layer says when it was flown and how fine it is, so you know how old this picture of the ground is.",
        targetId: "demo-globe",
        duration: 5500,
      },
      {
        title: "Measure what you see",
        message:
          "Draw a line across a grade or a ravine to get a measured elevation profile instead of a guess.",
        cardId: "elevation-profile",
        targetId: "demo-panel",
        duration: 6000,
      },
      {
        title: "Look, don't dig",
        message:
          "A shape in the LiDAR is a terrain feature, not a confirmed site. Historic places like Franklin are protected: stay on the trail, take photos and leave everything where it is.",
        targetId: "demo-panel",
        duration: 6500,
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
          "The Trail Scout lens looks at terrain, access, elevation and current conditions for a day on the trail.",
        targetId: "demo-globe",
        duration: 5000,
      },
      {
        title: "3D terrain",
        message:
          "Fly the valley on the 3D globe with satellite, road and hillshade basemaps, or switch to the 2D map for LiDAR and public land layers.",
        targetId: "demo-globe",
        duration: 5500,
      },
      {
        title: "NPS trail data",
        message:
          "National Park Service trails with surface, difficulty, length and accessibility, from the NPS API.",
        cardId: "nps-trails",
        targetId: "demo-panel",
        duration: 6000,
      },
      {
        title: "Nearby places",
        message:
          "OpenStreetMap trailheads, campgrounds, ranger stations and visitor centers near the spot, with distance and category.",
        targetId: "demo-nearby",
        duration: 5500,
      },
    ],
  },
];
