export type WalkthroughStep = {
  target: string;
  title: string;
  description: string;
};

export const LANDING_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: "landing-lens-tabs",
    title: "Pick what you're scouting for",
    description:
      "Discover, Trail or Hunt sets what the brief shows first. You can switch tabs later in the app.",
  },
  {
    target: "landing-locate-button",
    title: "Brief where you're standing",
    description:
      "Out in the field, this opens a brief for your GPS spot: terrain, saddles, public land, weather and coordinates.",
  },
  {
    target: "landing-location-input",
    title: "Or scout from home",
    description: "Type a place, an address or lat, long to open the LiDAR map and brief for that spot.",
  },
];

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    target: "lens-selector",
    title: "Choose Your Mission",
    description: "Select a lens to focus the analysis on what matters to you.",
  },
  {
    target: "search-bar",
    title: "Search Any Location",
    description: "Enter an address, landmark, or coordinates.",
  },
  {
    target: "globe",
    title: "Explore in 3D",
    description: "Click anywhere on the globe to analyze that location.",
  },
  {
    target: "score-card",
    title: "See Your Score",
    description: "Every location gets a mission-specific score based on 35+ data sources.",
  },
  {
    target: "drawing-tools",
    title: "Draw & Measure",
    description: "Mark areas of interest, measure distances, and export GeoJSON.",
  },
  {
    target: "card-library",
    title: "Deep Dive",
    description: "Open specialized cards for hazards, climate, infrastructure, and more.",
  },
];
