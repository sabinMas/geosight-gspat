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
    title: "Pick what matters to you",
    description: "The lens decides what the cards and the score look at first.",
  },
  {
    target: "search-bar",
    title: "Find a place",
    description: "Type a place, an address or lat, long.",
  },
  {
    target: "globe",
    title: "Or click the map",
    description: "Click anywhere on the map to load that spot.",
  },
  {
    target: "evidence-panel",
    title: "Read the cards",
    description:
      "The cards show what's known about the spot: terrain, weather, hazards, and a score out of 100.",
  },
  {
    target: "drawing-tools",
    title: "Draw and measure",
    description: "On the 3D globe you can measure a distance, draw an area or drop a pin.",
  },
  {
    target: "card-library",
    title: "Open more cards",
    description: "More cards lists the other cards you can add, like hazards, air quality and elevation.",
  },
];
