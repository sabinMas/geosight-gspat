import { getLensLabel, normalizeProfileId } from "@/lib/lenses";
import { MissionProfile } from "@/types";

const ALL_PROFILES: MissionProfile[] = [
  {
    id: "hiking",
    name: getLensLabel("hiking"),
    icon: "Trees",
    tagline: "Trails, views, water, and remoteness",
    description:
      "Use this lens to evaluate day-hike or outdoor recreation potential based on terrain variety, vegetation, water features, access, and climate comfort.",
    accentColor: "#5be49b",
    factors: [
      {
        key: "terrainVariety",
        label: "Terrain variety",
        weight: 0.23,
        scoreFn: "custom",
        params: { metric: "terrainVariety" },
        description: "Moderate elevation gain and terrain variety improve hiking appeal.",
      },
      {
        key: "vegetationDensity",
        label: "Vegetation density",
        weight: 0.18,
        scoreFn: "landcover",
        params: { mode: "vegetation" },
        description: "Forested and vegetated landscapes generally increase recreation value.",
      },
      {
        key: "waterFeatures",
        label: "Water features nearby",
        weight: 0.19,
        scoreFn: "distance",
        params: { source: "water", idealKm: 0.5, cutoffKm: 12, direction: "near" },
        description: "Waterfalls, rivers, lakes, and streams increase trail destination value.",
      },
      {
        key: "remoteness",
        label: "Distance from urban areas",
        weight: 0.15,
        scoreFn: "custom",
        params: { metric: "remoteness" },
        description: "A modest buffer from major roads can improve the feeling of remoteness.",
      },
      {
        key: "trailAccess",
        label: "Trail access",
        weight: 0.08,
        scoreFn: "custom",
        params: { metric: "trailAccess" },
        description: "Blends OSM-mapped trailhead and hiking-path counts with road proximity for day-use logistics.",
      },
      {
        key: "weather",
        label: "Climate / weather",
        weight: 0.09,
        scoreFn: "climate",
        params: { mode: "outdoor" },
        description: "Moderate temperatures and manageable precipitation support broader usability.",
      },
      {
        key: "airQuality",
        label: "Air quality",
        weight: 0.08,
        scoreFn: "custom",
        params: { metric: "airQuality" },
        description: "Uses OpenAQ PM2.5 and PM10 station readings, with Open-Meteo AQI as a fallback context signal.",
      },
      {
        key: "terrainSlope",
        label: "Slope and ruggedness",
        weight: 0.15,
        scoreFn: "custom",
        params: { metric: "slopeRuggedness" },
        description: "Varied terrain and slope changes increase trail interest and hiking challenge appeal.",
      },
      {
        key: "populationDensity",
        label: "Population density / remoteness",
        weight: 0.08,
        scoreFn: "custom",
        params: { metric: "populationDensity", context: "rural_preference" },
        description: "Lower population density indicates more remote, wilderness-like areas preferred for hiking.",
      },
      {
        key: "landCoverGlobal",
        label: "Global land cover type",
        weight: 0.10,
        scoreFn: "custom",
        params: { metric: "landCoverGlobal", context: "forest_coverage" },
        description: "Forest, shrubland, and natural vegetation provide scenic value and trail connectivity for hiking.",
      },
      {
        key: "floodHazard",
        label: "Flood hazard",
        weight: 0.06,
        scoreFn: "custom",
        params: { metric: "floodHazard", context: "general" },
        description: "High flood risk makes trails unsafe and unreliable during rainy seasons.",
      },
      {
        key: "droughtIndices",
        label: "Drought and water",
        weight: 0.08,
        scoreFn: "custom",
        params: { metric: "droughtIndices", context: "general" },
        description: "Severe drought impacts water availability on trails and in natural water sources.",
      },
      {
        key: "seismicHazard",
        label: "Seismic stability",
        weight: 0.04,
        scoreFn: "custom",
        params: { metric: "seismicHazard", context: "general" },
        description: "High seismic hazard increases rockfall, landslide, and trail instability risks.",
      },
    ],
    systemPrompt:
      "You are a geospatial intelligence expert focused on hiking, trail planning, and outdoor recreation suitability. Emphasize terrain character, water features, vegetation, access, remoteness, and weather comfort. When uncertainty exists, make it clear whether you are using direct geodata, live mapped nearby places, or inference about scenic and recreation value.",
    defaultLayers: { water: true, power: false, roads: true, heatmap: true, buildings: false },
    exampleQuestions: [
      "What's the terrain difficulty here?",
      "Are there water features for a day hike?",
      "How remote does this area feel?",
      "Would this support a scenic trail network?",
    ],
    recommendationBands: [
      { min: 85, text: "Outstanding outdoor recreation candidate with strong terrain and scenic signals." },
      { min: 70, text: "Promising hiking area with a few access or climate tradeoffs." },
      { min: 55, text: "Usable for recreation, but not a standout trail destination without more validation." },
      { min: 0, text: "Limited recreation appeal compared with stronger hiking candidates." },
    ],
  },
  {
    id: "energy-solar",
    name: "Energy & Solar",
    icon: "Zap",
    tagline: "Solar resource, wind potential, and grid access",
    description:
      "Evaluate sites for solar farms, wind projects, and distributed energy with emphasis on renewable resource, grid proximity, and land suitability.",
    accentColor: "#f59e0b",
    factors: [
      {
        key: "climate",
        label: "Solar irradiance",
        weight: 0.30,
        scoreFn: "climate",
        params: { mode: "outdoor" },
        description: "Sunny, dry climates with high irradiance days improve energy yield potential.",
      },
      {
        key: "powerInfrastructure",
        label: "Grid / transmission access",
        weight: 0.25,
        scoreFn: "distance",
        params: { source: "power", idealKm: 3, cutoffKm: 25, direction: "near" },
        description: "Proximity to substations and transmission corridors reduces interconnection cost.",
      },
      {
        key: "terrain",
        label: "Terrain flatness",
        weight: 0.18,
        scoreFn: "elevation",
        params: { mode: "buildability" },
        description: "Flatter terrain lowers installation cost and maximizes panel alignment.",
      },
      {
        key: "landClassification",
        label: "Land use suitability",
        weight: 0.15,
        scoreFn: "landcover",
        params: { mode: "developed" },
        description: "Open, barren, or previously disturbed land is preferred over dense forest or wetland.",
      },
      {
        key: "transportation",
        label: "Construction access",
        weight: 0.12,
        scoreFn: "distance",
        params: { source: "road", idealKm: 2, cutoffKm: 20, direction: "near" },
        description: "Road access supports equipment delivery and ongoing operations and maintenance.",
      },
    ],
    systemPrompt:
      "You are a geospatial intelligence expert focused on renewable energy siting — solar farms, wind projects, and distributed energy. Evaluate solar irradiance, wind exposure, grid proximity, land use suitability, and construction access. Be explicit when irradiance or wind resource data is derived from climate proxies rather than measured resource datasets.",
    defaultLayers: { water: false, power: true, roads: true, heatmap: false, buildings: false },
    exampleQuestions: [
      "How strong is the solar resource here?",
      "Is this site viable for a utility-scale solar farm?",
      "How far is the nearest grid interconnection point?",
      "What land-use constraints might affect permitting?",
    ],
    recommendationBands: [
      { min: 85, text: "Excellent renewable energy candidate with strong resource and good grid access." },
      { min: 70, text: "Promising energy site with manageable infrastructure or land-use tradeoffs." },
      { min: 55, text: "Potential energy site, but resource, grid, or permitting questions need resolution." },
      { min: 0, text: "Weak energy siting fit relative to higher-resource alternatives." },
    ],
  },
  {
    id: "emergency-response",
    name: "Emergency Response",
    icon: "ShieldAlert",
    tagline: "Access routes, population exposure, and facility gaps",
    description:
      "Analyze areas for emergency preparedness, disaster response staging, and critical facility placement with emphasis on road access, population reach, hazard concentration, and infrastructure gaps.",
    accentColor: "#ef4444",
    factors: [
      {
        key: "transportation",
        label: "Road / access network",
        weight: 0.30,
        scoreFn: "distance",
        params: { source: "road", idealKm: 1, cutoffKm: 8, direction: "near" },
        description: "Dense road networks and low travel times to arterials are essential for response coverage.",
      },
      {
        key: "trafficPopulation",
        label: "Population concentration",
        weight: 0.25,
        scoreFn: "custom",
        params: { metric: "commercialDemand" },
        description: "High population-density areas demand greater emergency resource proximity.",
      },
      {
        key: "floodRisk",
        label: "Hazard exposure",
        weight: 0.20,
        scoreFn: "custom",
        params: { metric: "floodRisk" },
        description: "Flood, fire, and seismic hazard concentration drives response priority and staging needs.",
      },
      {
        key: "broadbandConnectivity",
        label: "Communications readiness",
        weight: 0.15,
        scoreFn: "custom",
        params: { metric: "broadbandConnectivity", mode: "data_center" },
        description: "Broadband and cell coverage density supports real-time coordination and dispatch.",
      },
      {
        key: "powerInfrastructure",
        label: "Critical infrastructure",
        weight: 0.10,
        scoreFn: "distance",
        params: { source: "power", idealKm: 2, cutoffKm: 15, direction: "near" },
        description: "Proximity to power substations and utility corridors affects facility resilience.",
      },
    ],
    systemPrompt:
      "You are a geospatial intelligence expert focused on emergency preparedness and disaster response analysis. Evaluate road access, population exposure, hazard concentration, communications readiness, and critical infrastructure proximity. Be explicit when population data comes from land-cover and road-density proxies rather than census counts. Note when hazard signals are FEMA zone designations versus live event data.",
    defaultLayers: { water: true, power: true, roads: true, heatmap: false, buildings: false },
    exampleQuestions: [
      "How accessible is this area for emergency vehicles?",
      "Where are the biggest hazard exposure gaps?",
      "Is communications infrastructure reliable here?",
      "What population center is hardest to reach from this location?",
    ],
    recommendationBands: [
      { min: 85, text: "Well-connected area with strong access, low hazard exposure, and good infrastructure support." },
      { min: 70, text: "Adequate response posture with some access, hazard, or communications gaps to address." },
      { min: 55, text: "Moderate preparedness gaps — access, hazard, or communications constraints are significant." },
      { min: 0, text: "High-risk emergency management context with critical access or infrastructure deficits." },
    ],
  },
  {
    id: "field-research",
    name: "Field Research",
    icon: "FlaskConical",
    tagline: "Habitat quality, ecological diversity, and site access",
    description:
      "Evaluate field sites for ecological research, environmental monitoring, and conservation assessment with emphasis on habitat quality, topographic diversity, climate stability, and access.",
    accentColor: "#8b5cf6",
    factors: [
      {
        key: "landClassification",
        label: "Habitat & land cover",
        weight: 0.30,
        scoreFn: "landcover",
        params: { mode: "natural" },
        description: "Natural land cover (forest, wetland, grassland) indicates ecological richness for field study.",
      },
      {
        key: "waterProximity",
        label: "Aquatic features",
        weight: 0.25,
        scoreFn: "custom",
        params: { metric: "waterAccess" },
        description: "Proximity to rivers, lakes, and wetlands supports higher biodiversity and site connectivity.",
      },
      {
        key: "terrain",
        label: "Topographic diversity",
        weight: 0.20,
        scoreFn: "elevation",
        params: { mode: "outdoor" },
        description: "Varied terrain supports higher species diversity and more complex habitat mosaics.",
      },
      {
        key: "climate",
        label: "Climate stability",
        weight: 0.15,
        scoreFn: "climate",
        params: { mode: "outdoor" },
        description: "Moderate, stable climate conditions support long-term monitoring continuity.",
      },
      {
        key: "transportation",
        label: "Field access",
        weight: 0.10,
        scoreFn: "distance",
        params: { source: "road", idealKm: 3, cutoffKm: 25, direction: "near" },
        description: "Road proximity provides reasonable field access while allowing undisturbed habitat.",
      },
    ],
    systemPrompt:
      "You are a geospatial intelligence expert focused on ecological field research and environmental monitoring site selection. Evaluate habitat quality, ecological diversity indicators, topographic complexity, climate stability, and field access. Be explicit when habitat data is inferred from land-cover classification rather than species occurrence records. Note protected land designations when available.",
    defaultLayers: { water: true, power: false, roads: true, heatmap: false, buildings: false },
    exampleQuestions: [
      "What ecological features make this site interesting for research?",
      "How accessible is this site for field crews?",
      "What habitat types are present in this area?",
      "How does this compare to nearby reference sites?",
    ],
    recommendationBands: [
      { min: 85, text: "Excellent field research site with diverse habitat, good access, and stable climate." },
      { min: 70, text: "Strong research candidate with some access, habitat, or climate considerations." },
      { min: 55, text: "Moderate site quality — significant access, habitat, or climate constraints present." },
      { min: 0, text: "Challenging field research context with major access or habitat quality limitations." },
    ],
  },
];

/**
 * GeoSight v2 is a field scout for the outdoors. These profiles are the ones
 * people can pick. Home buying, site development, commercial, data center and
 * agriculture were retired in v2; their ids resolve to the default profile.
 */
const VISIBLE_PROFILE_IDS = ["hiking", "field-research", "emergency-response", "energy-solar"] as const;

export const PROFILES: MissionProfile[] = VISIBLE_PROFILE_IDS.map((id) => {
  const profile = ALL_PROFILES.find((candidate) => candidate.id === id);
  if (!profile) {
    throw new Error(`Missing profile definition: ${id}`);
  }
  return profile;
});

export const DEFAULT_PROFILE = PROFILES[0];

export const PROFILE_MAP = Object.fromEntries(PROFILES.map((profile) => [profile.id, profile])) as Record<
  string,
  MissionProfile
>;

export function getProfileById(profileId: string) {
  const normalizedProfileId = normalizeProfileId(profileId);
  return (normalizedProfileId ? PROFILE_MAP[normalizedProfileId] : undefined) ?? DEFAULT_PROFILE;
}
