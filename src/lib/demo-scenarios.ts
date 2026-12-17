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
    id: "trail-scout",
    label: "Trail Scout",
    tagline: "Exploring Yosemite Valley, CA for hiking & recreation planning",
    icon: "🥾",
    lat: 37.8651,
    lng: -119.5383,
    lensId: "trail-scout",
    appMode: "explorer",
    locationName: "Yosemite Valley, CA",
    steps: [
      {
        title: "Trail Scout — Yosemite Valley, CA",
        message:
          "The Trail Scout lens evaluates terrain, access, elevation profile, and current conditions for hiking and outdoor recreation planning.",
        targetId: "demo-globe",
        duration: 5000,
      },
      {
        title: "3D Terrain Navigation",
        message:
          "Powered by Cesium with live satellite, road, and hillshade basemaps. Switch to drive mode and navigate the terrain first-person with WASD controls.",
        targetId: "demo-globe",
        duration: 5500,
      },
      {
        title: "NPS Official Trail Data",
        message:
          "National Park Service trails: surface type, difficulty rating, length, and accessibility status pulled directly from the NPS API — not crowdsourced.",
        cardId: "nps-trails",
        targetId: "demo-panel",
        duration: 6000,
      },
      {
        title: "Nearby Places",
        message:
          "OpenStreetMap data surfaces trailheads, campgrounds, ranger stations, and visitor centers within the analysis radius — with distance and category.",
        targetId: "demo-nearby",
        duration: 5500,
      },
      {
        title: "Drought & Wildfire Conditions",
        message:
          "Precipitation deficit, aridity index, and fire proximity from NOAA and NASA — conditions that matter for backcountry safety and seasonal access.",
        cardId: "drought-risk",
        targetId: "demo-panel",
        duration: 6000,
      },
    ],
  },
  {
    id: "energy-solar",
    label: "Solar Site Analysis",
    tagline: "Evaluating Phoenix, AZ for a commercial solar installation",
    icon: "☀️",
    lat: 33.4484,
    lng: -112.074,
    lensId: "energy-solar",
    appMode: "explorer",
    locationName: "Phoenix, AZ",
    steps: [
      {
        title: "Solar Site Analysis — Phoenix, AZ",
        message:
          "The Energy & Solar lens pulls live NASA POWER climatology data — global horizontal irradiance, clearness index, UV index, and monthly solar averages for this exact coordinate.",
        targetId: "demo-globe",
        duration: 5000,
      },
      {
        title: "Solar Resource Card",
        message:
          "Annual GHI, peak sun hours, best/worst month, and clearness index from NASA POWER. The sky dome shows the sun's arc for today and the chart plots elevation across all 24 hours.",
        cardId: "solar-resource",
        targetId: "demo-panel",
        duration: 6500,
      },
      {
        title: "Live Sun Path & Time Slider",
        message:
          "Drag the time-of-day slider to see real solar elevation and azimuth at any hour. Shadow multiplier updates live — critical for panel tilt and shading analysis.",
        cardId: "solar-resource",
        targetId: "demo-panel",
        duration: 6500,
      },
      {
        title: "UV Index & Climate History",
        message:
          "Monthly UV index from NASA POWER alongside 30-year climate averages. Phoenix peaks above UV index 10 — high irradiance, minimal cloud cover, strong solar case.",
        cardId: "solar-resource",
        targetId: "demo-panel",
        duration: 6000,
      },
      {
        title: "GeoAnalyst — Solar Feasibility",
        message:
          "Ask GeoSight: 'Is this a strong site for a commercial solar installation?' The AI reasons over live irradiance, climate trajectory, and land use context — not generic advice.",
        cardId: "chat",
        targetId: "demo-panel",
        duration: 6000,
      },
    ],
  },
];
