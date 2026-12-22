import { buildExploreHref } from "@/lib/landing";

/**
 * Places in the US where USGS 3DEP bare-earth LiDAR shows something worth a
 * look, for exploring from home. Coordinates and each "shows" line come from
 * the source named on the entry (Wikipedia, NPS, state parks); the "look for"
 * line is a hint for what to turn on and where to look, not a survey result.
 */

export type DiscoveryCategory =
  | "volcanoes"
  | "ice-age"
  | "slides-faults"
  | "earthworks"
  | "rivers-dunes"
  | "rails-towns";

export interface LidarDiscovery {
  id: string;
  name: string;
  /** Place and state, for the card's second line and the explorer's label. */
  place: string;
  category: DiscoveryCategory;
  lat: number;
  lng: number;
  /** What is on the ground, as the source describes it. */
  shows: string;
  /** Which layer to turn on and what to look for. */
  lookFor: string;
  /** Where the coordinates and the "shows" line come from. */
  source: string;
  /** An existing guided demo for this place, if there is one. */
  demoScenarioId?: string;
}

export const DISCOVERY_CATEGORIES: { id: DiscoveryCategory; label: string }[] = [
  { id: "volcanoes", label: "Volcanoes and craters" },
  { id: "ice-age", label: "Ice Age floods and glaciers" },
  { id: "slides-faults", label: "Landslides and faults" },
  { id: "earthworks", label: "Ancient earthworks" },
  { id: "rivers-dunes", label: "Rivers, lakes and dunes" },
  { id: "rails-towns", label: "Old railroads and towns" },
];

export const LIDAR_DISCOVERIES: LidarDiscovery[] = [
  {
    id: "mount-st-helens",
    name: "Mount St. Helens crater",
    place: "Mount St. Helens, WA",
    category: "volcanoes",
    lat: 46.1912,
    lng: -122.1944,
    shows: "The 1980 eruption left a horseshoe-shaped crater about 1 to 1.8 miles wide and about 2,000 ft deep.",
    lookFor: "Turn on slope and follow the crater walls, then the dome inside the crater.",
    source: "Wikipedia",
  },
  {
    id: "sunset-crater",
    name: "Sunset Crater",
    place: "Sunset Crater Volcano, AZ",
    category: "volcanoes",
    lat: 35.3644,
    lng: -111.5036,
    shows: "A cinder cone about 1,120 ft high that erupted around AD 1085.",
    lookFor: "Hillshade shows the cone's round rim and the rough lava around its base.",
    source: "Wikipedia",
  },
  {
    id: "meteor-crater",
    name: "Meteor Crater",
    place: "Near Winslow, AZ",
    category: "volcanoes",
    lat: 35.0281,
    lng: -111.0233,
    shows: "An impact crater about 0.74 miles across and 560 ft deep.",
    lookFor: "Turn on contours to see how evenly the rim rises above the flat plain around it.",
    source: "Wikipedia",
  },
  {
    id: "craters-of-the-moon",
    name: "Craters of the Moon",
    place: "Craters of the Moon National Monument, ID",
    category: "volcanoes",
    lat: 43.4617,
    lng: -113.5628,
    shows: "A lava field of 618 square miles, with flows about 15,000 to 2,000 years old.",
    lookFor: "Hillshade shows the edges of separate flows and the cinder cones near the visitor center.",
    source: "Wikipedia and NPS",
  },
  {
    id: "dry-falls",
    name: "Dry Falls",
    place: "Sun Lakes-Dry Falls State Park, WA",
    category: "ice-age",
    lat: 47.6067,
    lng: -119.3644,
    shows: "A scalloped waterfall cliff about 3.5 miles long with four large alcoves, left dry after the Ice Age floods.",
    lookFor: "Hillshade shows the alcoves and the lakes in the old plunge pools below them.",
    source: "Washington State Parks and Wikipedia",
  },
  {
    id: "mima-mounds",
    name: "Mima Mounds",
    place: "Mima Mounds Natural Area Preserve, WA",
    category: "ice-age",
    lat: 46.89,
    lng: -123.05,
    shows: "Mounds spaced about 8 to 10 per acre that formed about 15,000 years ago. How they formed is still debated.",
    lookFor: "Zoom in with hillshade on to see the prairie as a field of small, evenly spaced bumps.",
    source: "Wikipedia",
  },
  {
    id: "hill-cumorah",
    name: "Drumlins near Palmyra",
    place: "Hill Cumorah, Manchester, NY",
    category: "ice-age",
    lat: 43.0065,
    lng: -77.2241,
    shows: "A drumlin, a long hill shaped under glacial ice, rising about 110 ft above the valley floor.",
    lookFor: "Zoom out a little with hillshade on: the drumlins nearby all point the same way the ice moved.",
    source: "Wikipedia",
  },
  {
    id: "oso-landslide",
    name: "Oso landslide",
    place: "SR 530 near Oso, WA",
    category: "slides-faults",
    lat: 48.2826,
    lng: -121.848,
    shows: "The 2014 landslide left debris 30 to 70 ft deep that dammed the North Fork Stillaguamish River.",
    lookFor: "Hillshade shows the slide's scar on the valley wall and older slides beside it.",
    source: "Wikipedia",
  },
  {
    id: "toe-jam-hill",
    name: "Toe Jam Hill fault scarp",
    place: "Bainbridge Island, WA",
    category: "slides-faults",
    lat: 47.5842,
    lng: -122.5022,
    shows: "The first fault scarp found with LiDAR, on a branch of the Seattle fault, with 3 or 4 earthquakes about 2,500 to 1,000 years ago.",
    lookFor: "The scarp runs just north of the hill. Turn on hillshade and look for a straight step in the forested ground.",
    source: "Wikipedia and USGS",
  },
  {
    id: "poverty-point",
    name: "Poverty Point",
    place: "Poverty Point World Heritage Site, LA",
    category: "earthworks",
    lat: 32.6367,
    lng: -91.4114,
    shows: "Six nested C-shaped ridges and earthen mounds, built about 1700 to 1100 BCE.",
    lookFor: "Hillshade shows the curved ridges. They are low, so zoom in close.",
    source: "Wikipedia",
  },
  {
    id: "monks-mound",
    name: "Monks Mound",
    place: "Cahokia Mounds, IL",
    category: "earthworks",
    lat: 38.6607,
    lng: -90.062,
    shows: "A platform mound about 100 ft high on a base of nearly 15 acres.",
    lookFor: "Turn on contours to see its terraces, then zoom out for the smaller mounds around it.",
    source: "Wikipedia",
  },
  {
    id: "serpent-mound",
    name: "Serpent Mound",
    place: "Peebles, OH",
    category: "earthworks",
    lat: 39.0264,
    lng: -83.4308,
    shows: "A serpent-shaped earthwork 1,348 ft long and about 1 to 3 ft high.",
    lookFor: "At 1 to 3 ft it is subtle. Zoom all the way in with hillshade on.",
    source: "Wikipedia",
  },
  {
    id: "newark-octagon",
    name: "Newark Octagon",
    place: "Newark Earthworks, OH",
    category: "earthworks",
    lat: 40.052,
    lng: -82.4464,
    shows: "An octagon of about 50 acres joined by an avenue to a circle of about 20 acres.",
    lookFor: "Hillshade shows the octagon's walls and the avenue to the circle.",
    source: "Ohio History Connection",
  },
  {
    id: "lake-chicot",
    name: "Lake Chicot",
    place: "Lake Village, AR",
    category: "rivers-dunes",
    lat: 33.3225,
    lng: -91.2783,
    shows: "An oxbow lake about 21 miles long, a bend the Mississippi River left behind.",
    lookFor: "Hillshade shows older curved river scars crossing the farmland nearby.",
    source: "Wikipedia",
  },
  {
    id: "lake-waccamaw",
    name: "Lake Waccamaw",
    place: "Lake Waccamaw, NC",
    category: "rivers-dunes",
    lat: 34.2867,
    lng: -78.5097,
    shows: "The largest natural Carolina bay lake, about 8,938 acres.",
    lookFor: "Zoom out with hillshade on and look for smaller oval Carolina bays in the land around it.",
    source: "Wikipedia",
  },
  {
    id: "crescent-lake",
    name: "Nebraska Sand Hills",
    place: "Crescent Lake National Wildlife Refuge, NE",
    category: "rivers-dunes",
    lat: 41.7286,
    lng: -102.3439,
    shows: "Large sand dunes, mostly grassed, with about a dozen lakes where the dunes dip below the water table.",
    lookFor: "Turn on slope to see the dune ridges and the flat lake basins between them.",
    source: "Wikipedia",
  },
  {
    id: "wellington",
    name: "Wellington and the Iron Goat Trail",
    place: "Stevens Pass, WA",
    category: "rails-towns",
    lat: 47.7494,
    lng: -121.1194,
    shows: "Site of the 1910 avalanche. The old Great Northern track and snow sheds are preserved on the Iron Goat Trail.",
    lookFor: "Hillshade shows the old railroad grade as a level shelf across the slope.",
    source: "Wikipedia",
  },
  {
    id: "franklin",
    name: "Franklin ghost town",
    place: "Green River Gorge, WA",
    category: "rails-towns",
    lat: 47.3031,
    lng: -121.9711,
    shows: "A coal town of about 1,000 people from the 1880s, now under second-growth forest.",
    lookFor: "Use the forest vs bare earth swipe to see grades and flat ground under the trees.",
    source: "GeoSight demo",
    demoScenarioId: "franklin",
  },
];

export const DISCOVERY_LENS_ID = "general-explore";

/** A link that opens the explorer on the discovery, in 3D or on the 2D map. */
export function discoveryHref(discovery: LidarDiscovery, view: "2d" | "3d"): string {
  const href = buildExploreHref({
    lensId: DISCOVERY_LENS_ID,
    lat: discovery.lat,
    lng: discovery.lng,
    locationQuery: discovery.name,
    appMode: "explorer",
    entrySource: "landing",
    demoScenarioId: discovery.demoScenarioId,
  });
  return `${href}&view=${view}&${DISCOVERY_PARAM}=${encodeURIComponent(discovery.id)}`;
}

/** The URL parameter that keeps the discovery tour card open in the explorer. */
export const DISCOVERY_PARAM = "discovery";

export function discoveryById(id: string | null | undefined): LidarDiscovery | null {
  if (!id) return null;
  return LIDAR_DISCOVERIES.find((discovery) => discovery.id === id) ?? null;
}

/** The next (step 1) or previous (step -1) place in the gallery, wrapping around. */
export function stepDiscovery(id: string, step: 1 | -1): LidarDiscovery {
  const index = LIDAR_DISCOVERIES.findIndex((discovery) => discovery.id === id);
  const from = index === -1 ? 0 : index;
  const count = LIDAR_DISCOVERIES.length;
  return LIDAR_DISCOVERIES[(((from + step) % count) + count) % count];
}

export function discoveriesIn(category: DiscoveryCategory | "all"): LidarDiscovery[] {
  return category === "all"
    ? LIDAR_DISCOVERIES
    : LIDAR_DISCOVERIES.filter((discovery) => discovery.category === category);
}

/** A random discovery, other than the one just shown when there is a choice. */
export function pickDiscovery(random: number, exceptId?: string): LidarDiscovery {
  const pool = LIDAR_DISCOVERIES.filter((discovery) => discovery.id !== exceptId);
  const list = pool.length > 0 ? pool : LIDAR_DISCOVERIES;
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(random * list.length)));
  return list[index];
}
