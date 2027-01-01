import {
  AppMode,
  CardAudience,
  CardComplexity,
  WorkspaceCardDefinition,
  WorkspaceCardDensityBudget,
  WorkspaceCardId,
  WorkspaceCardPreference,
  WorkspaceRevealTrigger,
} from "@/types";

const WORKSPACE_CARD_REGISTRY_BASE = [
  {
    id: "active-location",
    title: "Active location",
    summary: "Pin the current place and scan the key trust signals.",
    questionAnswered: "What is the current place and how trustworthy is the data around it?",
    regionCoverage: "Global - coverage quality varies by source domain",
    failureMode: "Shows available fields with status badges; null values shown as '--'",
    freshnessWindow: "Live on location change",
    nextActions: ["Open source awareness for full provenance", "Ask GeoSight a question", "Save site to comparison"],
    icon: "MapPin",
    category: "context",
    zone: "primary",
    emphasis: "primary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 10,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Select a place to see the current map focus and quick context.",
  },
  {
    id: "chat",
    title: "Ask GeoSight",
    summary: "Ask mission-aware questions grounded in the active place.",
    questionAnswered: "How should GeoSight interpret this place through the active mission lens?",
    regionCoverage: "Global - bounded by active geodata coverage",
    failureMode: "Falls back from Groq to Gemini to deterministic assessment",
    freshnessWindow: "Live per question",
    nextActions: ["Ask a follow-up question", "Switch between analysis and nearby places mode", "Open sources to inspect coverage"],
    icon: "MessageSquare",
    category: "analysis",
    zone: "primary",
    emphasis: "primary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 20,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Choose a place to start asking questions.",
  },
  {
    id: "results",
    title: "Results",
    summary: "Switch between trend summaries and nearby place discovery.",
    questionAnswered: "What are the strongest signals and nearby destinations around this place?",
    regionCoverage: "Global - nearby places depend on OpenStreetMap completeness",
    failureMode: "Shows loading state, empty results, or unavailable source messaging",
    freshnessWindow: "Analysis trends refresh on geodata change; nearby places on category/location change",
    nextActions: ["Open a trend or place for follow-up reasoning", "Switch categories", "Save a site for comparison"],
    icon: "PanelsTopLeft",
    category: "analysis",
    zone: "primary",
    emphasis: "primary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 30,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Switch between map analysis and nearby places for the active location.",
  },
  {
    id: "score",
    title: "Mission score",
    summary: "See the weighted suitability score for this mission.",
    questionAnswered: "How suitable is this location for the current mission profile?",
    regionCoverage: "Global - strongest where supporting live sources are available",
    failureMode: "Hides until geodata is ready; score factors degrade individually when data is missing",
    freshnessWindow: "Recomputed on geodata change",
    nextActions: ["Open factor breakdown", "Compare saved sites", "Use score as a first-pass shortlist signal"],
    icon: "Gauge",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 40,
    requiredData: ["score"],
    supportedProfiles: ["hiking"],
    emptyState: "GeoSight will calculate a mission score when geodata is ready.",
  },
  {
    id: "factor-breakdown",
    title: "Factor breakdown",
    summary: "Inspect how each factor changed the score.",
    questionAnswered: "Why did the mission score move up or down?",
    regionCoverage: "Global - depends on underlying score inputs",
    failureMode: "Shows only the factors that can be scored from the current geodata",
    freshnessWindow: "Recomputed on geodata change",
    nextActions: ["Inspect evidence types", "Open source awareness", "Compare factor behavior across sites"],
    icon: "BarChart3",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 50,
    requiredData: ["score"],
    supportedProfiles: ["hiking"],
    emptyState: "Open this to see the score explained factor by factor.",
  },
  {
    id: "compare",
    title: "Comparison",
    summary: "Review saved locations side by side.",
    questionAnswered: "Which saved candidate looks strongest once the same factors are compared side by side?",
    regionCoverage: "Global - driven by whatever saved sites the user captured",
    failureMode: "Prompts for more saved sites until at least two are available",
    freshnessWindow: "Updates when saved sites change",
    nextActions: ["Save another site", "Open source awareness for a compared site", "Use comparison to shortlist candidates"],
    icon: "Columns3",
    category: "comparison",
    zone: "workspace",
    emphasis: "optional",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 60,
    requiredData: ["saved-sites"],
    supportedProfiles: ["hiking"],
    emptyState: "Save at least two sites to unlock side-by-side comparison.",
  },
  {
    id: "terrain-viewer",
    title: "Terrain tools",
    summary: "Make the hills on the 3D globe taller or flatter.",
    questionAnswered: "What shape is the ground around this spot?",
    regionCoverage: "Global where Cesium terrain is available",
    failureMode: "Terrain controls remain interactive even if analysis data is missing",
    freshnessWindow: "Immediate client-side interaction",
    nextActions: ["Change the hill height", "Open elevation profile", "Zoom to another sub-area"],
    icon: "Mountain",
    category: "terrain",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 70,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Open it to change how tall the hills look on the 3D globe.",
  },
  {
    id: "elevation-profile",
    title: "Elevation profile",
    summary: "Inspect a sampled terrain transect through the region.",
    questionAnswered: "How does elevation change across the active region?",
    regionCoverage: "US high-res via USGS; global via Copernicus 90 m (Open-Meteo)",
    failureMode: "Returns partial or null transect values when elevation providers fail",
    freshnessWindow: "On demand with 6 hour elevation caching",
    nextActions: ["Adjust transect length", "Pair with terrain viewer", "Use slope context in analysis"],
    icon: "LineChart",
    category: "terrain",
    zone: "workspace",
    emphasis: "optional",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 80,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Open this to inspect an elevation transect across the active region.",
  },
  {
    id: "image-upload",
    title: "Imagery tools",
    summary: "Upload imagery and add remote-sensing context.",
    questionAnswered: "What does a quick client-side pixel histogram suggest about this uploaded image?",
    regionCoverage: "Global - client-side only",
    failureMode: "Shows upload UI only until an image is selected or parsed successfully",
    freshnessWindow: "Immediate on upload",
    nextActions: ["Upload an image", "Open land classification", "Use results as a heuristic only"],
    icon: "ImagePlus",
    category: "media",
    zone: "workspace",
    emphasis: "optional",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 90,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Upload imagery when you want image-based land-cover context.",
  },
  {
    id: "land-classifier",
    title: "Land classification",
    summary: "Review inferred land-cover buckets.",
    questionAnswered: "What rough land-cover mix does GeoSight infer from uploaded imagery or map context?",
    regionCoverage: "Global - heuristic client-side or geodata-derived estimates only",
    failureMode: "Shows only available buckets and hides zero-value classes",
    freshnessWindow: "Updates on upload or geodata-derived land-cover refresh",
    nextActions: ["Treat as heuristic", "Compare with map-derived land cover", "Open source awareness for limitations"],
    icon: "Leaf",
    category: "media",
    zone: "workspace",
    emphasis: "optional",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 100,
    requiredData: ["classification"],
    supportedProfiles: ["hiking"],
    emptyState: "Open land classification after uploading imagery or using geodata-derived cover.",
  },
  {
    id: "source-awareness",
    title: "Source awareness",
    summary: "Check provider freshness, coverage, and confidence.",
    questionAnswered: "Where did this location intelligence come from and how much should I trust it?",
    regionCoverage: "Global - reflects the active source registry context",
    failureMode: "Shows limited and unavailable states explicitly instead of hiding them",
    freshnessWindow: "Updates on geodata change",
    nextActions: ["Inspect a weak source", "Compare source limits across regions", "Use it to explain confidence gaps"],
    icon: "ShieldCheck",
    category: "context",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 110,
    requiredData: ["source-metadata"],
    supportedProfiles: ["hiking"],
    emptyState: "Review source freshness, coverage, and confidence here.",
  },

  {
    id: "hazard-context",
    title: "Hazard context",
    summary: "Earthquakes, active fires, global disaster alerts, and weather risk signals for the active area.",
    questionAnswered: "What live risk signals stand out at this location right now?",
    regionCoverage: "Global earthquakes via USGS; global fire via NASA FIRMS; global weather via Open-Meteo; global disaster alerts via GDACS",
    failureMode: "Each signal degrades independently and shows status badge when limited or unavailable",
    freshnessWindow: "Earthquakes 6h / Fire 3h / Weather 6h / GDACS 15m",
    nextActions: ["Compare hazard signals across saved sites", "Open source awareness for data limits", "Ask GeoSight to interpret the risk profile"],
    icon: "ShieldAlert",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 116,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see earthquake, fire, and weather hazard context.",
  },
  {
    id: "climate-history",
    title: "Climate trends (10-year)",
    summary: "Historical temperature and precipitation trends from 2015-2024.",
    questionAnswered: "Is this location warming, cooling, or stable over the past decade?",
    regionCoverage: "Global - Open-Meteo historical archive",
    failureMode: "Shows unavailable message if historical data cannot be retrieved",
    freshnessWindow: "Archived through previous calendar year",
    nextActions: ["Compare with current climate snapshot", "Review air quality trends"],
    icon: "TrendingUp",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 85,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see 10-year climate trends.",
  },
  {
    id: "broadband-context",
    title: "Broadband context",
    summary: "Point-level FCC availability in the US, plus Eurostat household broadband baselines in Europe.",
    questionAnswered: "How strong is the fixed-broadband baseline here right now?",
    regionCoverage: "US address-level via FCC Broadband Map; Europe country-level household baseline via Eurostat",
    failureMode: "Shows unavailable or limited state explicitly when the point lookup or country-level baseline is unsupported",
    freshnessWindow: "FCC cached up to 24 hours; Eurostat follows official annual releases",
    nextActions: ["Compare another corridor", "Pair with mission score", "Open source awareness for limits"],
    icon: "Wifi",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 118,
    requiredData: ["geodata", "score"],
    supportedProfiles: [],
    emptyState: "Select a location to inspect broadband context for the active point or region.",
  },
  {
    id: "flood-risk",
    title: "Flood risk",
    summary: "Read the FEMA flood-zone designation with a simple risk badge.",
    questionAnswered: "Is this point inside a mapped Special Flood Hazard Area or a lower-risk zone?",
    regionCoverage: "United States only via FEMA NFHL",
    failureMode: "Shows unsupported region or missing FEMA response instead of inferring flood safety",
    freshnessWindow: "Cached up to 24 hours",
    nextActions: ["Compare another parcel", "Cross-check local floodplain rules", "Use with residential due diligence"],
    icon: "Waves",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 119,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a US location to inspect FEMA flood-zone context.",
  },
  {
    id: "cooling-water",
    title: "Cooling water",
    summary: "Nearest stream gauge, discharge, and mapped water access for cooling context.",
    questionAnswered: "Is there a meaningful nearby water source with live USGS discharge context?",
    regionCoverage: "United States gauges plus mapped waterways elsewhere",
    failureMode: "Falls back to mapped water proximity when no live USGS gauge is nearby",
    freshnessWindow: "Waterways on location change; gauges cached 15-30 minutes",
    nextActions: ["Compare gauge volumes across sites", "Cross-check permitting and rights", "Pair with flood risk"],
    icon: "Droplets",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 120,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a location to inspect nearby mapped water and USGS gauge context.",
  },
  {
    id: "groundwater",
    title: "Groundwater levels",
    summary: "Nearby USGS monitoring wells and current water table depth.",
    questionAnswered: "How deep is the water table here and what does it mean for construction or water access?",
    regionCoverage: "United States - USGS groundwater monitoring network",
    failureMode: "Shows unavailable message when no wells are in range",
    freshnessWindow: "Live readings within 30 days",
    nextActions: ["Check soil profile for drainage context", "Compare with flood risk"],
    icon: "Droplets",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 180,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a US location to see groundwater monitoring data.",
  },
  {
    id: "soil-profile",
    title: "Soil profile",
    summary: "USDA soil type, drainage, depth to bedrock, and water table.",
    questionAnswered: "What kind of ground is beneath this location and what does it mean for building or drainage?",
    regionCoverage: "United States - NRCS SSURGO soil survey",
    failureMode: "Shows unavailable message when soil data is not mapped",
    freshnessWindow: "Periodic survey updates",
    nextActions: ["Check groundwater levels", "Review flood risk", "Assess terrain"],
    icon: "Layers",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 190,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a US location to see soil survey data.",
  },
  {
    id: "seismic-design",
    title: "Seismic risk profile",
    summary: "USGS site-specific seismic hazard and design parameters.",
    questionAnswered: "What is the statistical ground shaking risk at this site for the next 50 years?",
    regionCoverage: "United States - USGS seismic design maps (ASCE 7-22)",
    failureMode: "Shows unavailable message outside US coverage",
    freshnessWindow: "Based on ASCE 7-22 reference document",
    nextActions: ["Check earthquake history", "Review terrain stability"],
    icon: "Activity",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 200,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a US location to see seismic design parameters.",
  },
  {
    id: "air-quality",
    title: "Air quality",
    summary: "Nearest particle-monitoring station context with a color-coded AQI badge.",
    questionAnswered: "What does the nearest live PM2.5 / PM10 reading suggest about air quality here?",
    regionCoverage: "Global where OpenAQ stations exist; Open-Meteo fallback context where they do not",
    failureMode: "Shows station gaps explicitly instead of guessing air quality",
    freshnessWindow: "Cached up to 30 minutes",
    nextActions: ["Compare nearby neighborhoods or trailheads", "Use with climate context", "Inspect source status"],
    icon: "Wind",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 121,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to inspect OpenAQ or Open-Meteo air-quality context.",
  },
  {
    id: "contamination-risk",
    title: "Contamination screening",
    summary: "Nearby Superfund and TRI context with a warning badge for close-in sites.",
    questionAnswered: "Are there contamination-screening signals nearby that deserve due diligence?",
    regionCoverage: "United States only via EPA Envirofacts",
    failureMode: "Shows unsupported region or unavailable EPA screening explicitly",
    freshnessWindow: "Cached up to 12 hours",
    nextActions: ["Cross-check parcel and remediation history", "Compare another candidate", "Use with flood context"],
    icon: "TriangleAlert",
    category: "planning",
    zone: "workspace",
    emphasis: "optional",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 122,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a US location to inspect nearby EPA contamination-screening context.",
  },
  {
    id: "earthquake-history",
    title: "Earthquake history",
    summary: "5-year USGS ComCat seismic record — event count by year, M4+ events list, and max magnitude.",
    questionAnswered: "How seismically active has this area been over the past five years?",
    regionCoverage: "Global — USGS ComCat covers all recorded earthquakes worldwide",
    failureMode: "Shows unavailable state when USGS does not respond or returns no events",
    freshnessWindow: "Cached 24 hours per coordinate",
    nextActions: ["Review seismic design profile", "Compare hazard context", "Check terrain stability"],
    icon: "Activity",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 125,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see the 5-year earthquake history.",
  },
  {
    id: "fire-history",
    title: "Wildfire history",
    summary: "Mapped wildfires within 15 miles over the last 10 years: acres by year, the largest fires, and the years that stand out.",
    questionAnswered: "Has this area experienced elevated wildfire activity in recent years?",
    regionCoverage: "United States only, from NIFC fire outlines of 10 acres or more",
    failureMode: "Years that did not load are named and left blank; outside the US the card says it has no fire maps there",
    freshnessWindow: "Cached 24 hours per coordinate",
    nextActions: ["Check hazard context for current fire alerts", "Review air quality", "Use with outdoor fit"],
    icon: "Flame",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 126,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see the wildfire history for this area.",
  },
  {
    id: "multi-hazard-resilience",
    title: "Multi-hazard resilience",
    summary: "Compound resilience score across seismic, flood, fire, air quality, contamination, and disaster alerts.",
    questionAnswered: "How does this place stack up across all major hazard domains at once?",
    regionCoverage: "Global for fire, air quality, and alerts — US-only for seismic design, flood zone, and contamination",
    failureMode: "Non-US locations show unavailable for seismic, flood, and contamination domains; compound score uses available signals",
    freshnessWindow: "Live — pulls from the same hazard feeds as individual hazard cards",
    nextActions: ["Drill into individual hazard cards", "Compare compound score across saved sites", "Review source trust panel"],
    icon: "ShieldAlert",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 127,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to build the multi-hazard resilience summary.",
  },
  {
    id: "resilience-score",
    title: "Hazard resilience",
    summary: "Composite multi-hazard resilience score across flood, seismic, fire, contamination, and air quality.",
    questionAnswered: "How resilient is this location across the major environmental hazard domains?",
    regionCoverage: "US-primary; flood, seismic, and air quality have global fallbacks",
    failureMode: "Individual domain scores degrade to 'unknown' when source data is missing",
    freshnessWindow: "Recomputed on geodata change",
    nextActions: ["Inspect source data for each domain", "Compare resilience across saved sites"],
    icon: "ShieldCheck",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 310,
    requiredData: [] as const,
    supportedProfiles: ["hiking"],
    emptyState: "Search a location to see the multi-hazard resilience score.",
  },
  {
    id: "hazard-details",
    title: "Hazard parameters",
    summary: "Raw seismic, flood, fire, and disaster event data for analyst-level review.",
    questionAnswered: "What are the exact technical hazard parameters for this location?",
    regionCoverage: "Global for fire/alerts/air quality; US-only for seismic design and FEMA flood zones",
    failureMode: "Unavailable domains shown with explicit coverage notes; US-only data labeled",
    freshnessWindow: "Live on location change",
    nextActions: ["Cross-reference with Multi-hazard resilience score", "Open source awareness to check data status"],
    icon: "FileSearch",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 85,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a place to see raw hazard parameters.",
  },
  {
    id: "drought-risk",
    title: "Drought risk",
    summary: "Precipitation deficit trend + aridity class + heat amplification → 4-tier drought risk rating from Open-Meteo historical archive.",
    questionAnswered: "Is this location experiencing a multi-year precipitation deficit, and how does aridity and warming amplify drought pressure?",
    regionCoverage: "Global — Open-Meteo ERA5 historical archive (2015–2024)",
    failureMode: "Shows unavailable state when climate history is absent; degrades gracefully with partial year coverage",
    freshnessWindow: "Recomputed on geodata change; underlying archive cached 24 hours",
    nextActions: ["Compare vs climate history card", "Check weather forecast for near-term precipitation", "Review cooling water access if water stress is a concern"],
    icon: "Droplets",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 128,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar"],
    emptyState: "Select a location to assess multi-year drought pressure.",
  },
  {
    id: "disaster-alerts",
    title: "Live disaster alerts",
    summary: "GDACS global disaster feed — active flood, earthquake, tropical cyclone, drought, and wildfire events at Orange and Red alert levels.",
    questionAnswered: "Are there any active major disaster events near this location right now?",
    regionCoverage: "Global — GDACS UN/EU joint initiative disaster feed",
    failureMode: "Shows unavailable state when GDACS feed cannot be reached; empty state (no alerts) is a valid and positive result",
    freshnessWindow: "Live on location change; GDACS feed refreshes every few hours",
    nextActions: [
      "Check multi-hazard resilience score for long-term context",
      "Review hazard details for technical parameters",
      "Open weather forecast for near-term conditions",
    ],
    icon: "ShieldAlert",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 129,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar", "emergency-response"],
    emptyState: "Select a location to check the live global disaster alert feed.",
  },
  {
    id: "wildfire-risk",
    title: "Wildfire risk index",
    summary: "Structural fire risk synthesis: current NASA FIRMS fire proximity + climate aridity + vegetation fuel load + temperature trend → 4-tier risk rating.",
    questionAnswered: "Structurally, how fire-prone is this location — beyond just whether fires are burning right now?",
    regionCoverage: "Global for climate aridity and temperature trend; NASA FIRMS fire detection global when API key is configured; OSM land cover global",
    failureMode: "Applies estimated penalty for unknown FIRMS data; aridity and vegetation factors still score when available",
    freshnessWindow: "Recomputed on geodata change; underlying fire and climate data live",
    nextActions: [
      "Check wildfire history for year-by-year fire seasons",
      "Review drought risk for climate dryness context",
      "Open disaster alerts for active GDACS events",
    ],
    icon: "Flame",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 130,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar", "emergency-response"],
    emptyState: "Select a location to assess structural wildfire risk.",
  },
  {
    id: "thermal-load",
    title: "Cooling load",
    summary: "Thermal environment assessment: ambient temperature + wind cooling potential + climate trajectory → efficiency rating for cooling-dependent infrastructure.",
    questionAnswered: "How thermally demanding is this location for cooling operations, and is the burden growing over time?",
    regionCoverage: "Global — Open-Meteo current forecast (temperature, wind) and ERA5 archive (2015–2024 trend)",
    failureMode: "Degrades gracefully when wind or trend data is unavailable; temperature-only scoring still produces a valid rating",
    freshnessWindow: "Recomputed on geodata change; forecast data cached 6 hours",
    nextActions: [
      "Review climate history for long-run temperature trends",
      "Check drought risk for water stress context",
      "Open weather forecast for near-term conditions",
    ],
    icon: "Thermometer",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 131,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar"],
    emptyState: "Select a location to assess thermal load and cooling efficiency.",
  },
  {
    id: "stream-gauges",
    title: "Stream gauge network",
    summary: "Active USGS stream gauges within 50 km: flow classification, drainage area context, and surface water availability rating.",
    questionAnswered: "Is there adequate surface water flow nearby, and how reliable is the nearest gauge for water sourcing or flood context?",
    regionCoverage: "Contiguous United States — USGS NWIS real-time instantaneous values",
    failureMode: "Shows empty state with coverage note when no gauges found within 50 km; individual gauges degrade gracefully when discharge or drainage area is absent",
    freshnessWindow: "Recomputed on geodata change; USGS NWIS data typically has 15-minute lag",
    nextActions: [
      "Review cooling water card for intake feasibility",
      "Check flood risk for downstream context",
      "Open groundwater card if surface supply is low",
    ],
    icon: "Waves",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 132,
    requiredData: ["geodata"],
    supportedProfiles: [],
    emptyState: "Select a US location to see active stream gauges and surface water availability.",
  },
  {
    id: "attribute-table",
    title: "Attribute table",
    summary: "Inspect imported layer records in a searchable feature table.",
    questionAnswered: "What attributes are attached to the features in my imported layer?",
    regionCoverage: "Global - driven by the user's imported data",
    failureMode: "Prompts for an imported layer when none is available and auto-detects property columns from uploaded features.",
    freshnessWindow: "Immediate on imported-layer change",
    nextActions: [
      "Import another geospatial file",
      "Filter the table by property value",
      "Select a row to highlight the feature on the globe",
    ],
    icon: "Table2",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 133,
    requiredData: ["imported-layer"],
    supportedProfiles: ["hiking"],
    emptyState: "Import a geospatial layer to inspect its feature attributes.",
  },
  {
    id: "solar-resource",
    title: "Solar resource",
    summary: "NASA POWER satellite-derived irradiance: annual GHI, peak sun hours, clearness index, and monthly profile — global coverage, no API key required.",
    questionAnswered: "How much solar energy is available at this location, and when does it peak or dip across the year?",
    regionCoverage: "Global — NASA POWER 22-year climatological averages (2001–2022)",
    failureMode: "Shows empty state when NASA POWER is unreachable; individual fields degrade gracefully when clearness or clear-sky values are absent",
    freshnessWindow: "Climatological averages cached 7 days; values do not change frequently",
    nextActions: [
      "Check thermal load card for cooling energy demand context",
      "Review climate history for temperature and precipitation trends",
      "Cross-reference with wind data for hybrid energy site assessment",
    ],
    icon: "Sun",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: false,
    defaultOrder: 133,
    requiredData: ["geodata"],
    supportedProfiles: ["energy-solar"],
    emptyState: "Select a location to see solar irradiance and peak sun hours.",
  },
  {
    id: "nps-trails",
    title: "NPS trails & parks",
    summary: "Nearby National Park Service units with hiking — distances, activities, entrance fees, and NPS page links.",
    questionAnswered: "Which national parks and recreation areas with hiking are within reach of this location?",
    regionCoverage: "United States — National Park Service API, requires NPS_API_KEY",
    failureMode: "Shows configuration prompt when NPS_API_KEY is absent; shows empty state when no NPS parks are within 200 km",
    freshnessWindow: "Cached 1 hour per coordinate",
    nextActions: [
      "Check outdoor fit card for climate and air quality suitability",
      "Review terrain viewer for elevation and slope context",
      "Use trip summary card for full outdoor readiness overview",
    ],
    icon: "Trees",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 134,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a US location to discover nearby National Park Service units with hiking.",
  },
  {
    id: "terrain-export",
    title: "Heightmap export",
    summary: "Download a 16-bit grayscale PNG heightmap from AWS terrain tiles for use in Unreal Engine, Unity, or GIS tools.",
    questionAnswered: "How do I get elevation data for this location as a file I can use in a game engine or GIS?",
    regionCoverage: "Global — AWS Terrain Tiles (Mapzen/Nextzen terrarium format, public)",
    failureMode: "Shows error if the area is too large (> 400 tiles) or if terrain tile fetch fails",
    freshnessWindow: "Tiles cached 7 days",
    nextActions: [
      "Import the PNG into Unreal Engine as a Landscape heightmap layer",
      "Import into Unity Terrain using the Terrain Toolkit or raw import",
      "Open in QGIS as a single-band raster and set elevation range metadata",
    ],
    icon: "Mountain",
    category: "terrain",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: false,
    defaultOrder: 135,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to export a terrain heightmap.",
  },
  {
    id: "route-planner",
    title: "Route planner",
    summary: "Get a point-to-point route between two locations — hiking path for Trail Scout, driving route for Road Trip. Displays on the 3D globe with distance and estimated travel time.",
    questionAnswered: "What is the best path between two locations for hiking or driving?",
    regionCoverage: "Global — OSRM open routing (OpenStreetMap road/trail network)",
    failureMode: "Shows error when no road/trail connection exists between locations; OSRM public API may be slow for remote areas",
    freshnessWindow: "Routes cached 1 hour per coordinate pair",
    nextActions: [
      "Zoom to the route on the globe to inspect terrain along the path",
      "Ask GeoAnalyst about hazards, elevation change, or conditions along the route",
    ],
    icon: "Route",
    category: "planning",
    zone: "workspace",
    emphasis: "primary",
    defaultSize: "standard",
    defaultVisibility: true,
    defaultOrder: 136,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Enter a start and end location to plot a route on the globe.",
  },
  {
    id: "data-discovery",
    title: "Custom data discovery",
    summary: "Import vector data from public WFS endpoints.",
    questionAnswered: "What custom geospatial features are available here?",
    regionCoverage: "Global - driven by available WFS endpoints and custom sources",
    failureMode: "Each WFS service degrades independently; CORS issues surface clearly with workaround guidance",
    freshnessWindow: "Live per query; responses cached 5 minutes per bbox",
    nextActions: [
      "Select a WFS endpoint",
      "Pick a feature type",
      "Review features on the globe",
      "Inspect attribute table",
    ],
    icon: "Database",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: true,
    defaultOrder: 137,
    requiredData: [],
    supportedProfiles: ["hiking"],
    emptyState: "Select a WFS data source to import custom vector features.",
  },
] as const;

function getRevealTriggers(cardId: WorkspaceCardId): WorkspaceRevealTrigger[] {
  switch (cardId) {
    case "active-location":
      return ["location_selected"];
    case "chat":
      return ["ask_reasoning", "location_selected"];
    case "results":
      return ["ask_summary", "location_selected"];
    case "score":
      return ["ask_reasoning", "location_selected"];
    case "factor-breakdown":
      return ["ask_reasoning", "ask_comparison"];
    case "compare":
      return ["ask_comparison"];
    case "terrain-viewer":
    case "elevation-profile":
    case "terrain-export":
      return ["ask_terrain"];
    case "image-upload":
    case "land-classifier":
      return ["ask_imagery"];
    case "source-awareness":
      return ["ask_trust", "report_opened"];
    case "hazard-context":
      return ["ask_hazard"];
    case "earthquake-history":
    case "fire-history":
      return ["ask_hazard", "location_selected"];
    case "wildfire-risk":
      return ["ask_wildfire", "ask_hazard", "location_selected"];
    case "disaster-alerts":
      return ["ask_alerts", "ask_hazard", "location_selected"];
    case "drought-risk":
      return ["ask_climate", "location_selected"];
    case "thermal-load":
      return ["ask_climate", "location_selected"];
    case "stream-gauges":
      return ["ask_hazard", "location_selected"];
    case "attribute-table":
      return ["location_selected"];
    case "solar-resource":
      return ["ask_climate", "location_selected"];
    case "outdoor-fit":
      return ["ask_reasoning", "ask_hazard", "location_selected"];
    case "trip-summary":
      return ["ask_reasoning", "location_selected"];
    case "data-discovery":
      return ["location_selected"];
    default:
      return ["ask_reasoning"];
  }
}

function getDensityBudget(cardId: WorkspaceCardId): WorkspaceCardDensityBudget {
  switch (cardId) {
    case "active-location":
    case "results":
    case "score":
    case "hazard-context":
      return "low";
    case "chat":
    case "compare":
    case "source-awareness":
    case "factor-breakdown":
      return "high";
    default:
      return "medium";
  }
}

function getRevealTier(card: (typeof WORKSPACE_CARD_REGISTRY_BASE)[number]) {
  if (card.zone === "primary") {
    return "primary" as const;
  }

  if (card.emphasis === "optional") {
    return "deep_dive" as const;
  }

  return "supporting" as const;
}

function getSummaryVariant(card: (typeof WORKSPACE_CARD_REGISTRY_BASE)[number]) {
  switch (card.id) {
    case "active-location":
      return "Pin the place and scan the essentials.";
    case "chat":
      return "Ask a direct question about this place.";
    case "results":
      return "See the strongest live signals fast.";
    case "source-awareness":
      return "Inspect freshness, coverage, and trust.";
    case "compare":
      return "Compare saved sites side by side.";
    default:
      return card.summary;
  }
}

function getModeVisibility(cardId: WorkspaceCardId): { explorer: boolean; pro: boolean } {
  // Explorer-only
  if (cardId === "outdoor-fit" || cardId === "trip-summary") return { explorer: true, pro: false };

  // Visible in both modes
  const bothModes = new Set<WorkspaceCardId>([
    "active-location",
    "chat",
    "results",
    "compare",
    "terrain-viewer",
    "elevation-profile",
    "terrain-export",
    "hazard-context",
    "climate-history",
    "flood-risk",
    "air-quality",
    "earthquake-history",
    "fire-history",
    // Opened by "Why score" and "Open full source details".
    "factor-breakdown",
    "source-awareness",
    // Domain-specific cards for explorer lenses (energy, weather, disaster)
    "solar-resource",
    "thermal-load",
    "wildfire-risk",
    "disaster-alerts",
    "drought-risk",
  ]);
  if (bothModes.has(cardId)) return { explorer: true, pro: true };

  // Pro-only (hidden in Explorer)
  return { explorer: false, pro: true };
}

function getAudience(cardId: WorkspaceCardId): CardAudience {
  const proOnly = new Set<WorkspaceCardId>([
    "score",
    "image-upload",
    "land-classifier",
    "broadband-context",
    "cooling-water",
    "groundwater",
    "soil-profile",
    "seismic-design",
    "contamination-risk",
    "weather-forecast",
    "demographics-context",
    "attribute-table",
  ]);
  if (proOnly.has(cardId)) return "pro";
  if (cardId === "outdoor-fit" || cardId === "trip-summary") return "public";
  return "both";
}

function getComplexity(cardId: WorkspaceCardId): CardComplexity {
  const advanced = new Set<WorkspaceCardId>([
    "score",
    "factor-breakdown",
    "broadband-context",
    "cooling-water",
    "groundwater",
    "soil-profile",
    "seismic-design",
    "contamination-risk",
    "attribute-table",
    "image-upload",
    "land-classifier",
  ]);
  return advanced.has(cardId) ? "advanced" : "simple";
}

function getExplorerLabel(cardId: WorkspaceCardId): string | undefined {
  const labels: Partial<Record<WorkspaceCardId, string>> = {
    "active-location": "This spot",
    "factor-breakdown": "Why this score",
    "source-awareness": "Where this comes from",
    "disaster-alerts": "Disaster alerts",
    "wildfire-risk": "Wildfire risk",
    "drought-risk": "How dry is it?",
    "solar-resource": "Sun and solar",
    "route-planner": "Plan a route",
    chat: "Ask anything",
    results: "Nearby places",
    compare: "Compare spots",
    "terrain-viewer": "Terrain view",
    "elevation-profile": "How steep is it?",
    "hazard-context": "Risk snapshot",
    "climate-history": "Weather history",
    "flood-risk": "Flood zone",
    "air-quality": "Air quality",
    "outdoor-fit": "Outdoor fit",
    "trip-summary": "Trip summary",
    "earthquake-history": "Quake history",
    "fire-history": "Fire history",
  };
  return labels[cardId];
}

function getExplorerSummary(cardId: WorkspaceCardId): string | undefined {
  const summaries: Partial<Record<WorkspaceCardId, string>> = {
    "active-location": "The place you picked and what's around it.",
    "factor-breakdown": "What raised the score here and what lowered it.",
    "source-awareness": "Who the readings come from, how fresh they are and what is missing.",
    "disaster-alerts": "Big disasters worldwide right now, and how far off they are.",
    "wildfire-risk": "An estimate of fire risk from fires nearby, dryness and plants.",
    "drought-risk": "Recent rain and dryness next to the longer record.",
    "solar-resource": "How much sun this place gets.",
    "route-planner": "Walk or drive between points you pick.",
    chat: "Ask a plain-English question about this place.",
    results: "See what's nearby and what stands out.",
    compare: "Compare a few spots side by side.",
    "terrain-viewer": "Make the hills on the 3D globe taller or flatter.",
    "elevation-profile": "See how steep the terrain is across this area.",
    "hazard-context": "A quick look at quakes, fires and weather nearby.",
    "climate-history": "Ten years of weather trends for this spot.",
    "flood-risk": "Is this area in a flood zone?",
    "air-quality": "How clean is the air here?",
    "outdoor-fit": "Is this place good for outdoor activities?",
    "trip-summary": "A plain-English overview of what makes this place worth visiting.",
    "earthquake-history": "How many quakes has this area seen in the last 5 years?",
    "fire-history": "Has this area had bad wildfire seasons recently?",
  };
  return summaries[cardId];
}

const EXPLORER_ONLY_CARDS: WorkspaceCardDefinition[] = [
  {
    id: "outdoor-fit",
    title: "Outdoor fit",
    summary: "A plain-English read on how suitable this location is for outdoor use.",
    questionAnswered: "Is this place good for hiking, hunting, or general outdoor activities?",
    regionCoverage: "Global where terrain and climate data are available",
    failureMode: "Shows partial assessment when some data sources are unavailable",
    freshnessWindow: "Recomputed on location change",
    nextActions: [
      "Check terrain viewer for more detail",
      "Open elevation profile",
      "Ask GeoSight a specific question",
    ],
    icon: "Trees",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: true,
    defaultOrder: 25,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see the outdoor suitability summary.",
    revealTier: "supporting",
    revealTriggers: ["location_selected", "ask_terrain"],
    summaryVariant: "Plain-English outdoor suitability for this place.",
    compactActions: ["Check terrain viewer", "Open elevation profile"],
    densityBudget: "medium",
    audience: "public",
    complexity: "simple",
    explorerLabel: "Outdoor fit",
    explorerSummary: "Is this place good for outdoor activities?",
    modeVisibility: { explorer: true, pro: false },
  },
  {
    id: "trip-summary",
    title: "Trip summary",
    summary: "AI-generated plain-English overview of this location for the active Explorer lens.",
    questionAnswered: "What makes this place worth visiting — or not?",
    regionCoverage: "Global — backed by GeoAnalyst with Explorer-mode prompting",
    failureMode: "Falls back to a deterministic summary when AI is unavailable",
    freshnessWindow: "Generated on demand per location",
    nextActions: [
      "Ask GeoSight a follow-up question",
      "Open hazard context for risk details",
      "Open terrain viewer",
    ],
    icon: "Sparkles",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 35,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to get an AI-generated trip summary.",
    revealTier: "supporting",
    revealTriggers: ["location_selected", "ask_summary"],
    summaryVariant: "Plain-English overview of what makes this place worth a visit.",
    compactActions: ["Ask a follow-up", "Open hazard context"],
    densityBudget: "medium",
    audience: "public",
    complexity: "simple",
    explorerLabel: "Trip summary",
    explorerSummary: "A plain-English overview of this place.",
    modeVisibility: { explorer: true, pro: false },
  },
  {
    id: "site-readiness",
    title: "Site readiness",
    summary: "Go/caution/risk screen across road access, power grid, broadband, flood exposure, soil drainage, and seismic site class.",
    questionAnswered: "What are the key infrastructure and hazard constraints for developing this site?",
    regionCoverage: "Road and power global via OSM. Broadband US (FCC) or Eurostat baseline. Flood, soil, seismic US only.",
    failureMode: "Non-US locations show unavailable for flood, soil, and seismic signals; road/power/broadband still populate",
    freshnessWindow: "Recomputed on location change from live geodata bundle",
    nextActions: [
      "Drill into flood risk card for FEMA detail",
      "Open soil profile for SSURGO data",
      "Check seismic design card for ASCE 7-22 values",
    ],
    icon: "ClipboardCheck",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "wide",
    defaultVisibility: true,
    defaultOrder: 42,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar"],
    emptyState: "Select a location to run the site readiness screen.",
    revealTier: "supporting",
    revealTriggers: ["location_selected", "ask_reasoning"],
    summaryVariant: "Six-signal go/caution/risk screen for site development.",
    compactActions: ["Open flood risk card", "Check seismic design"],
    densityBudget: "medium",
    audience: "both",
    complexity: "simple",
    modeVisibility: { explorer: false, pro: true },
  },
  {
    id: "infrastructure-access",
    title: "Infrastructure access",
    summary: "Raw proximity measurements to road, power grid, water body, and broadband for this location.",
    questionAnswered: "How far is this site from the four key infrastructure inputs — road, power, water, and broadband?",
    regionCoverage: "Road, power, water global via OSM. Broadband US (FCC) or Eurostat baseline.",
    failureMode: "Shows no-data for sources that did not return results; distances are straight-line, not routed",
    freshnessWindow: "Recomputed on location change from live geodata bundle",
    nextActions: [
      "Open site readiness for a scored summary",
      "Check broadband card for provider detail",
      "Review cooling water for surface water specifics",
    ],
    icon: "Cable",
    category: "planning",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: true,
    defaultOrder: 43,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking", "energy-solar"],
    emptyState: "Select a location to see infrastructure proximity data.",
    revealTier: "supporting",
    revealTriggers: ["location_selected", "ask_reasoning"],
    summaryVariant: "Raw distances to road, power, water, and broadband.",
    compactActions: ["Open site readiness", "Check broadband card"],
    densityBudget: "medium",
    audience: "both",
    complexity: "simple",
    modeVisibility: { explorer: false, pro: true },
  },
  {
    id: "local-access",
    title: "Local access",
    summary: "Derived walkability proxy score from OSM-mapped amenity density — transit, food, commercial, and healthcare.",
    questionAnswered: "How walkable and service-rich is this location based on mapped amenities?",
    regionCoverage: "Global where OpenStreetMap coverage is sufficient",
    failureMode: "Score will read low in areas with sparse OSM data regardless of true density",
    freshnessWindow: "Recomputed on location change from live OSM data",
    nextActions: [
      "Open local access for a walkability breakdown",
      "Check nearby places for destination-level detail",
      "Open demographics context for population density",
    ],
    icon: "MapPin",
    category: "analysis",
    zone: "workspace",
    emphasis: "secondary",
    defaultSize: "standard",
    defaultVisibility: true,
    defaultOrder: 30,
    requiredData: ["geodata"],
    supportedProfiles: ["hiking"],
    emptyState: "Select a location to see the local access score.",
    revealTier: "supporting",
    revealTriggers: ["location_selected", "ask_reasoning"],
    summaryVariant: "Proxy walkability score from transit, food, commercial, and healthcare density.",
    compactActions: ["Check nearby places", "Open demographics"],
    densityBudget: "medium",
    audience: "public",
    complexity: "simple",
    explorerLabel: "Local access",
    explorerSummary: "How walkable is this location?",
    modeVisibility: { explorer: true, pro: true },
  },
];

export const WORKSPACE_CARD_REGISTRY: WorkspaceCardDefinition[] = [
  ...WORKSPACE_CARD_REGISTRY_BASE.map((card) => ({
    ...card,
    nextActions: [...card.nextActions],
    requiredData: [...card.requiredData],
    supportedProfiles: [...card.supportedProfiles],
    revealTier: getRevealTier(card),
    revealTriggers: getRevealTriggers(card.id),
    summaryVariant: getSummaryVariant(card),
    compactActions: [...card.nextActions.slice(0, 2)],
    densityBudget: getDensityBudget(card.id),
    audience: getAudience(card.id),
    complexity: getComplexity(card.id),
    explorerLabel: getExplorerLabel(card.id),
    explorerSummary: getExplorerSummary(card.id),
    modeVisibility: getModeVisibility(card.id),
  })),
  ...EXPLORER_ONLY_CARDS,
];

export const WORKSPACE_CARD_GROUPS = [
  { key: "context", label: "The basics" },
  { key: "analysis", label: "Analysis" },
  { key: "planning", label: "Planning" },
  { key: "terrain", label: "Terrain tools" },
  { key: "media", label: "Imagery tools" },
  { key: "comparison", label: "Comparison" },
] as const;

/** The plain name and line to show for a card; the title is the older, technical one. */
export function cardLabel(card: WorkspaceCardDefinition): string {
  return card.explorerLabel ?? card.title;
}

export function cardSummary(card: WorkspaceCardDefinition): string {
  return card.explorerSummary ?? card.summary;
}

export const WORKSPACE_CARD_MAP = Object.fromEntries(
  WORKSPACE_CARD_REGISTRY.map((card) => [card.id, card]),
) as Record<WorkspaceCardId, WorkspaceCardDefinition>;

const VISIBLE_CARDS_BY_PROFILE: Record<AppMode, Record<string, WorkspaceCardId[]>> = {
  explorer: {
    hiking: ["active-location", "chat", "results", "outdoor-fit", "trip-summary", "nps-trails", "route-planner"],
    "energy-solar": ["active-location", "chat", "results", "solar-resource", "thermal-load", "climate-history"],
    "emergency-response": ["active-location", "chat", "results", "hazard-context", "wildfire-risk", "disaster-alerts"],
    "field-research": ["active-location", "chat", "results", "terrain-viewer", "elevation-profile", "air-quality"],
  },
  pro: {
    hiking: ["active-location", "chat", "results", "nps-trails", "weather-forecast", "outdoor-fit", "trip-summary", "route-planner"],
    "energy-solar": [
      "active-location",
      "chat",
      "results",
      "solar-resource",
      "thermal-load",
      "infrastructure-access",
      "site-readiness",
      "climate-history",
      "wildfire-risk",
    ],
    "emergency-response": [
      "active-location",
      "chat",
      "results",
      "hazard-context",
      "flood-risk",
      "wildfire-risk",
      "disaster-alerts",
    ],
    "field-research": [
      "active-location",
      "chat",
      "results",
      "terrain-viewer",
      "elevation-profile",
      "air-quality",
      "climate-history",
    ],
  },
};

export function getWorkspaceCardDefaults(profileId: string, mode: AppMode) {
  const visibleSet = new Set(
    VISIBLE_CARDS_BY_PROFILE[mode][profileId] ?? VISIBLE_CARDS_BY_PROFILE[mode].hiking,
  );

  return WORKSPACE_CARD_REGISTRY.reduce<Record<WorkspaceCardId, boolean>>((acc, card) => {
    acc[card.id] = visibleSet.has(card.id);
    return acc;
  }, {} as Record<WorkspaceCardId, boolean>);
}

// Cards that are available for every profile regardless of supportedProfiles.
// Keeps core navigation (active-location, chat, results) and universal analysis
// tools working for new profiles (energy-solar, agriculture, etc.) without
// requiring each card to enumerate every profile ID.
const UNIVERSAL_CARD_IDS = new Set<WorkspaceCardId>([
  "active-location",
  "chat",
  "results",
  "score",
  "factor-breakdown",
  "compare",
  "terrain-viewer",
  "elevation-profile",
  "terrain-export",
  "image-upload",
  "land-classifier",
  "source-awareness",
  "hazard-context",
  "climate-history",
  "flood-risk",
  "air-quality",
  "earthquake-history",
  "fire-history",
]);

export function getWorkspaceCardsForProfile(profileId: string) {
  return WORKSPACE_CARD_REGISTRY.filter(
    (card) => UNIVERSAL_CARD_IDS.has(card.id) || card.supportedProfiles.includes(profileId),
  ).sort((a, b) => a.defaultOrder - b.defaultOrder);
}

export function mergeWorkspacePreferences(
  profileId: string,
  mode: AppMode,
  preferences: Partial<Record<WorkspaceCardId, boolean>> = {},
) {
  const defaults = getWorkspaceCardDefaults(profileId, mode);

  return Object.keys(defaults).reduce<Record<WorkspaceCardId, boolean>>((acc, key) => {
    const cardId = key as WorkspaceCardId;
    acc[cardId] = preferences[cardId] ?? defaults[cardId];
    return acc;
  }, {} as Record<WorkspaceCardId, boolean>);
}

export function toWorkspaceCardPreferences(
  visibility: Record<WorkspaceCardId, boolean>,
) {
  return Object.entries(visibility).map(([cardId, visible]) => ({
    cardId: cardId as WorkspaceCardId,
    visible,
  })) satisfies WorkspaceCardPreference[];
}
