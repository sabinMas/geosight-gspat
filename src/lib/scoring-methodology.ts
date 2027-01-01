export interface ScoringMethodologyEntry {
  description: string;
  calibration: string;
  scoreRange: string;
  nullBehavior: string;
}

const LEFT_OUT =
  "Left out of the score when its data is missing, and the rest is averaged. No score is shown when less than 70% of the weight is known.";

export const SCORING_METHODOLOGY: Record<string, ScoringMethodologyEntry> = {
  scoreCountSignal: {
    description:
      "Converts a count-based signal into a score by scaling from a low-count penalty toward an ideal-count target and flattening once the count is high enough.",
    calibration:
      "Used for amenities, providers, and other count-based context where more is helpful up to a mission-specific ceiling rather than indefinitely.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  scoreFromDistance: {
    description:
      "Linear interpolation between ideal and cutoff distances, with support for either proximity-favored or remoteness-favored factors.",
    calibration:
      "Ideal and cutoff distances are tuned per mission profile so infrastructure-heavy profiles reward tighter access while recreation profiles tolerate or reward more separation.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  scoreTerrain: {
    description:
      "Step-function scoring over elevation bands. Different modes reward lower buildability-friendly terrain or mid-elevation terrain variety depending on the mission.",
    calibration:
      "Cooling and commercial cases favor flatter lower-elevation terrain; hiking favors moderate relief and visual variety; residential buildability sits between those extremes.",
    scoreRange: "30-90",
    nullBehavior: LEFT_OUT,
  },
  scoreDischargeVolume: {
    description:
      "Scores mapped stream-gauge discharge using discrete flow bands so larger nearby rivers rate higher for cooling-water context.",
    calibration:
      "Thresholds roughly separate very large rivers, medium industrially relevant flows, and small streams that are less meaningful for cooling or water-intake screening.",
    scoreRange: "28-100",
    nullBehavior: LEFT_OUT,
  },
  scoreClimate: {
    description:
      "Blends temperature and cooling-demand metrics for infrastructure cases or temperature and precipitation comfort for outdoor-use cases.",
    calibration:
      "Cooling mode rewards cooler annual conditions and fewer cooling degree days; outdoor mode favors moderate temperatures and manageable precipitation.",
    scoreRange: "20-100",
    nullBehavior: LEFT_OUT,
  },
  scoreLandCover: {
    description:
      "Transforms land-cover class mix into a suitability score by weighting favorable and constrained surface types differently for each mission.",
    calibration:
      "Developed and industrial surfaces are favored for infrastructure, vegetation for hiking, mixed urban/open land for residential, and dense developed land for commercial uses.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  scoreBroadbandAvailability: {
    description:
      "Uses FCC point-level provider and speed data in the US, and falls back to Eurostat country-level household broadband percentages in Europe.",
    calibration:
      "Data-center mode uses stricter throughput targets than residential mode for US point lookups, while Europe-wide baselines score from fixed and mobile household coverage shares instead of pretending to be address-level service.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  scoreFloodRisk: {
    description:
      "Maps FEMA flood-zone designations to a simple infrastructure or residential suitability score, heavily penalizing Special Flood Hazard Areas.",
    calibration:
      "Zone X receives the strongest score, mapped SFHAs receive the strongest penalty, and lower-confidence zones like B, C, and D sit in the middle.",
    scoreRange: "0-100",
    nullBehavior: "Returns 60 when FEMA coverage is unavailable and 58 when no flood-zone result is returned.",
  },
  scoreAirQualityContext: {
    description:
      "Prefers direct OpenAQ particulate readings when available and otherwise falls back to Open-Meteo AQI context to estimate environmental comfort.",
    calibration:
      "The scoring bands mirror familiar air-quality categories: good conditions score high while unhealthy and hazardous ranges degrade sharply.",
    scoreRange: "10-94",
    nullBehavior: "Returns 60 when neither station data nor AQI context is available.",
  },
  scoreContaminationRisk: {
    description:
      "Starts from a high baseline and subtracts penalties for nearby Superfund counts, TRI facility counts, and close-in contamination proximity.",
    calibration:
      "Superfund sites carry the strongest penalty, TRI facilities add lighter screening friction, and very close Superfund proximity triggers an extra deduction.",
    scoreRange: "15-92",
    nullBehavior: "Returns around 58-60 when EPA contamination screening is unavailable or empty.",
  },
  scoreWaterAccess: {
    description:
      "Blends mapped water-body proximity, distance to the nearest live USGS gauge, and discharge volume into a single cooling-water access score.",
    calibration:
      "Mapped access sets the baseline, gauge distance refines whether the water source is instrumented nearby, and discharge volume pushes large reliable rivers upward.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  scoreGroundwaterDepth: {
    description:
      "Scores the nearest groundwater well's latest depth-to-water reading, using different thresholds for infrastructure and residential screening.",
    calibration:
      "Data-center screening prefers deeper water tables to reduce dewatering exposure, while residential screening prefers moderate depths that avoid both saturation and extreme excavation complexity.",
    scoreRange: "40-100",
    nullBehavior: LEFT_OUT,
  },
  scoreSoilBuildability: {
    description:
      "Translates drainage class and hydrologic soil group into a coarse buildability score for foundations and site drainage.",
    calibration:
      "Well-drained group A soils receive the strongest score, group B with moderate drainage remains favorable, group C is middling, and poorly drained group D soils receive the sharpest penalty.",
    scoreRange: "30-95",
    nullBehavior: LEFT_OUT,
  },
  scoreSeismicRisk: {
    description:
      "Uses USGS peak ground acceleration as an inverse shaking-risk score where lower PGA corresponds to easier structural design conditions.",
    calibration:
      "The bands roughly separate very low, low-to-moderate, moderate, and high seismic design burden for screening purposes.",
    scoreRange: "30-95",
    nullBehavior: "Returns 60 when seismic design values are unavailable.",
  },
  scoreHazardAlerts: {
    description:
      "Scores the current regional disaster risk using GDACS live alert counts. Red-level alerts trigger the sharpest penalty; orange/elevated alerts apply a moderate penalty; high global alert volumes apply a light penalty; quiet periods score highest.",
    calibration:
      "Thresholds are count-based: any active red alert drops the score to 25, any elevated alert drops it to 50, more than ten total active alerts drop it to 65, and a quiet global period scores 85. Null data returns a neutral 70 rather than tanking the score.",
    scoreRange: "25-85",
    nullBehavior: "Returns 70 when GDACS alert data is unavailable, treating the absence of data as a mildly cautious neutral rather than assuming safety or danger.",
  },
  hazardAlerts: {
    description:
      "Regional disaster alert exposure uses the GDACS live global alert feed. Alert severity and count at the time of analysis are translated into a risk-adjusted score.",
    calibration:
      "The factor is intended as a global first-pass hazard signal supplementing site-specific FEMA and seismic data, not as a replacement for local emergency planning or engineering assessment.",
    scoreRange: "25-85",
    nullBehavior: LEFT_OUT,
  },
  waterProximity: {
    description:
      "Uses the straight-line distance to the nearest mapped river, stream or lake.",
    calibration:
      "Within 1 km scores highest and 15 km lowest. When the map has no water within its 8 km search, 8 km is used.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  terrain: {
    description:
      "Discover uses the slope at the spot, where sloping ground scores above flat ground. Energy uses elevation bands that favor low ground.",
    calibration:
      "Slopes of 15 to 30 degrees score highest for Discover; past 40 degrees, too steep to walk, scores the same as flat ground.",
    scoreRange: "30-90",
    nullBehavior: LEFT_OUT,
  },
  terrainSlope: {
    description:
      "Uses the slope at the spot. It measures how interesting the ground is, not how easy it is to walk.",
    calibration:
      "Slopes of 15 to 30 degrees score highest. Past 30 degrees the score drops, and past 40, too steep to walk in most places, it scores the same as flat ground.",
    scoreRange: "45-95",
    nullBehavior: LEFT_OUT,
  },
  powerInfrastructure: {
    description:
      "Utility access is scored from the nearest power corridor or substation distance using the standard distance interpolation method.",
    calibration:
      "Data-center and commercial profiles use tighter ideal distances so nearby utility adjacency is rewarded more strongly than in general exploration.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  climate: {
    description:
      "Uses today's average temperature (60%) and today's rain or snow (40%) at the spot.",
    calibration:
      "Around 15 C and dry scores highest. 5 mm is treated as a wet day and 15 mm as a washout. It says nothing about the climate over a year.",
    scoreRange: "20-100",
    nullBehavior: LEFT_OUT,
  },
  transportation: {
    description:
      "Road transportation uses distance interpolation, rewarding close but not necessarily zero-distance access to mapped roads and corridors.",
    calibration:
      "Infrastructure profiles use relatively tight ideal access because construction and operations logistics worsen as road distance increases.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  landClassification: {
    description:
      "Land classification is derived from GeoSight's land-cover mix and then scored differently by mission: natural land and water for Discover, and developed or open ground for energy. It is a count of what people have mapped on OpenStreetMap, not a satellite measurement.",
    calibration:
      "The same underlying land-cover data is interpreted through mission-specific weightings rather than one universal land-cover score.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  broadbandConnectivity: {
    description:
      "Broadband readiness blends provider count, top download/upload speeds, and technology mix, with stricter throughput expectations for infrastructure than for housing.",
    calibration:
      "Fiber availability adds a bonus, cable adds a smaller lift, and fixed wireless reduces the score slightly when it is the strongest available option.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  floodRisk: {
    description:
      "Flood risk translates FEMA zone designations into a planning score, with mapped Special Flood Hazard Areas taking the steepest penalty.",
    calibration:
      "This is a screening heuristic for due diligence, not a parcel-scale hydraulic model or local floodplain permit determination.",
    scoreRange: "0-100",
    nullBehavior: LEFT_OUT,
  },
  contaminationRisk: {
    description:
      "Contamination screening subtracts penalties for nearby Superfund and TRI context, with stronger deductions when a Superfund site is both present and close.",
    calibration:
      "The factor is intentionally conservative and is meant to trigger diligence rather than declare a site unusable on its own.",
    scoreRange: "15-92",
    nullBehavior: LEFT_OUT,
  },
  terrainVariety: {
    description:
      "Uses elevation bands that rise from sea level to about 220 m and level off above that. Slope is a separate check.",
    calibration:
      "Higher ground tends to mean hills and views, but elevation alone can't tell a high plain from a mountain.",
    scoreRange: "42-88",
    nullBehavior: LEFT_OUT,
  },
  vegetationDensity: {
    description:
      "Vegetation density uses the land-cover scoring mode that rewards vegetation, forest, and some agricultural land while discounting constrained urban or barren surfaces.",
    calibration:
      "It is intended as a recreation and scenic-context factor, not an ecological health index.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  waterFeatures: {
    description:
      "Water features nearby use direct water-distance interpolation, rewarding close rivers, lakes, and streams for recreation appeal.",
    calibration:
      "Hiking profiles use a much tighter ideal distance than infrastructure profiles because visible, reachable water is part of the destination value.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  remoteness: {
    description:
      "Remoteness combines a far-from-roads score with mapped trailhead density, balancing solitude with practical recreation access.",
    calibration:
      "This factor intentionally rewards some separation from roads without treating total inaccessibility as ideal.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  trailAccess: {
    description:
      "Trail access blends OSM-mapped trailhead and named hiking-path counts (65% weight) with road proximity for day-use logistics (35% weight). The trailhead count is a derived live signal from the Overpass/OSM query; road distance is a direct live measurement.",
    calibration:
      "3 trailheads scores near the ideal; 12+ saturates the count signal. Road proximity is still required because most trailheads involve vehicular access. The blend upgrades this factor from a road-proxy to a live trail-density signal.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  weather: {
    description:
      "Uses today's average temperature (60%) and today's rain or snow (40%) at the spot.",
    calibration:
      "Around 15 C and dry scores highest. 5 mm is treated as a wet day and 15 mm as a washout. It says nothing about the climate over a year.",
    scoreRange: "25-100",
    nullBehavior: LEFT_OUT,
  },
  airQuality: {
    description:
      "Air quality uses direct OpenAQ particulate readings when possible and falls back to Open-Meteo AQI context when station coverage is sparse.",
    calibration:
      "The factor is calibrated for lifestyle and recreation screening, not medical risk certification or regulatory compliance.",
    scoreRange: "10-94",
    nullBehavior: LEFT_OUT,
  },
  roadTransit: {
    description:
      "Road and transit access is scored from proximity to mapped roads and corridors, serving as a combined commuting and access proxy.",
    calibration:
      "Residential scoring uses closer ideal access than hiking but wider cutoffs than freight-heavy commercial screening.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  buildability: {
    description:
      "Residential buildability uses the terrain helper's buildability mode, which rewards lower and more moderate terrain over high or complex relief.",
    calibration:
      "It is a coarse grading and constructability signal, not a geotechnical slope-stability model.",
    scoreRange: "30-88",
    nullBehavior: LEFT_OUT,
  },
  groundwaterDepth: {
    description:
      "Groundwater depth uses the nearest recent USGS well reading. Data-center scoring favors deeper water tables; residential scoring favors a moderate depth band.",
    calibration:
      "This is a screening signal for dewatering and foundation context, not a parcel-specific hydrogeologic study.",
    scoreRange: "40-100",
    nullBehavior: LEFT_OUT,
  },
  soilBuildability: {
    description:
      "Soil buildability uses NRCS soil drainage class and hydrologic group to estimate whether the ground is favorable for drainage and foundation work.",
    calibration:
      "It rewards well-drained group A and B soils and penalizes poorly drained group D soils most strongly.",
    scoreRange: "30-95",
    nullBehavior: LEFT_OUT,
  },
  seismicRisk: {
    description:
      "Seismic risk uses USGS design-map PGA values as an inverse structural-risk score so lower shaking potential receives a higher screening score.",
    calibration:
      "This is a code-oriented hazard screening metric, not a replacement for structural engineering or site-specific geotechnical review.",
    scoreRange: "30-95",
    nullBehavior: LEFT_OUT,
  },
  slopeRuggedness: {
    description:
      "Slope and terrain ruggedness combine Horn's method slope gradient with Terrain Ruggedness Index (TRI) to assess constructability, accessibility, and development cost.",
    calibration:
      "Flatter, smoother terrain (slope < 5°, TRI < 15 m) rates highest for development missions; steeper, more rugged terrain (slope > 30°, TRI > 50 m) rates lowest. Hiking missions reward moderate to steep terrain for variety and interest.",
    scoreRange: "35-90",
    nullBehavior: LEFT_OUT,
  },
  amenities: {
    description:
      "Amenity density combines mapped food, transit, and park counts with a modest road-access bonus and a lighter urban-land-cover adjustment.",
    calibration:
      "It is intended as a neighborhood convenience proxy for housing, not a full walkability or retail-demand model.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  trafficPopulation: {
    description:
      "Traffic and population density use the commercial-demand heuristic: commercial venue count, food-and-drink count, road access, and urban land-cover all act as demand proxies.",
    calibration:
      "This is intentionally a first-pass screening factor because the project does not yet use parcel-level traffic counts or sub-city population grids globally.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  freightAccess: {
    description:
      "Freight access uses the standard road-distance interpolation with tighter commercial thresholds, rewarding close access to major corridors.",
    calibration:
      "Warehouse and logistics use cases receive stronger penalties once road access moves beyond the commercial cutoff distance.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  commercialDensity: {
    description:
      "Existing commercial density blends commercial venue count, developed-land intensity, and power proximity into a corridor-activity heuristic.",
    calibration:
      "The factor is aimed at retail and warehouse context, where visible activity and utility readiness often reinforce each other.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  landCostIndicators: {
    description:
      "Land cost indicators estimate practical development friction from road access, power access, and commercially oriented land-cover mix.",
    calibration:
      "This is a heuristic proxy for early site-readiness cost, not an appraisal or parcel-price model.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
  utilities: {
    description:
      "Commercial utility infrastructure uses power-distance interpolation, rewarding closer access to substations or corridors.",
    calibration:
      "It is tuned to site-readiness screening rather than electric-load modeling or utility-capacity guarantees.",
    scoreRange: "15-100",
    nullBehavior: LEFT_OUT,
  },
};

export function getMethodologyForFactor(factorKey: string) {
  const entry = SCORING_METHODOLOGY[factorKey] ?? SCORING_METHODOLOGY.scoreFromDistance;

  return `${entry.description} ${entry.calibration} Score range: ${entry.scoreRange}. ${entry.nullBehavior}`;
}
