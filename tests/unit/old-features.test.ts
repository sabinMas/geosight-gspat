import {
  bearingDegrees,
  buildOldFeaturesQuery,
  classifyOldFeature,
  compassPoint,
  describeOldFeatureDistance,
  parseOldFeatures,
} from "@/lib/old-features";

const spot = { lat: 47.3031, lng: -121.9711 };

describe("old features near a spot", () => {
  it("asks Overpass for mines, old grades, townsites and the rest around the spot", () => {
    const query = buildOldFeaturesQuery(spot, 4000);
    expect(query).toContain("around:4000,47.303100,-121.971100");
    expect(query).toContain("mine_shaft");
    expect(query).toContain('way["railway"~"^(abandoned|disused|dismantled|razed)$"]');
    expect(query).toContain('nwr["abandoned:place"]');
    expect(query).toContain("out tags center");
  });

  it("sorts what OSM tags into plain kinds and skips the rest", () => {
    expect(classifyOldFeature({ historic: "mine_adit" })).toBe("mine");
    expect(classifyOldFeature({ "disused:man_made": "mineshaft" })).toBe("mine");
    expect(classifyOldFeature({ railway: "abandoned" })).toBe("railroad");
    expect(classifyOldFeature({ "abandoned:place": "village", name: "Franklin" })).toBe("townsite");
    expect(classifyOldFeature({ historic: "ruins" })).toBe("ruins");
    expect(classifyOldFeature({ historic: "charcoal_pile" })).toBe("kiln");
    expect(classifyOldFeature({ landuse: "quarry" })).toBe("quarry");
    expect(classifyOldFeature({ historic: "memorial" })).toBeNull();
    expect(classifyOldFeature(undefined)).toBeNull();
  });

  it("lists the nearest first and shows a railroad mapped in pieces once", () => {
    const features = parseOldFeatures(
      {
        elements: [
          { id: 1, type: "way", center: { lat: 47.32, lon: -121.97 }, tags: { railway: "abandoned", name: "Old Grade" } },
          { id: 2, type: "way", center: { lat: 47.31, lon: -121.97 }, tags: { railway: "abandoned", name: "Old Grade" } },
          { id: 3, type: "node", lat: 47.3035, lon: -121.9711, tags: { historic: "mine_shaft" } },
          { id: 4, type: "node", lat: 47.3, lon: -121.96, tags: { historic: "memorial", name: "Plaque" } },
          { id: 5, type: "node", tags: { historic: "ruins" } },
        ],
      },
      spot,
    );
    expect(features.map((f) => f.id)).toEqual(["node/3", "way/2"]);
    expect(features[0].kind).toBe("mine");
    expect(features[0].isLine).toBe(false);
    expect(features[1].name).toBe("Old Grade");
    expect(features[1].isLine).toBe(true);
  });

  it("keeps two unnamed mines apart when they are not at the same place", () => {
    const features = parseOldFeatures(
      {
        elements: [
          { id: 1, type: "node", lat: 47.31, lon: -121.97, tags: { historic: "mine" } },
          { id: 2, type: "node", lat: 47.32, lon: -121.97, tags: { historic: "mine" } },
          { id: 3, type: "node", lat: 47.3101, lon: -121.9701, tags: { historic: "mine" } },
        ],
      },
      spot,
    );
    expect(features).toHaveLength(2);
  });

  it("caps the list", () => {
    const elements = Array.from({ length: 20 }, (_, i) => ({
      id: i,
      type: "node",
      lat: 47.3 + i * 0.002,
      lon: -121.97,
      tags: { historic: "ruins" },
    }));
    expect(parseOldFeatures({ elements }, spot, 5)).toHaveLength(5);
  });

  it("gives distance and direction in miles and compass points", () => {
    expect(bearingDegrees(spot, { lat: 47.4, lng: -121.9711 })).toBeCloseTo(0, 0);
    expect(bearingDegrees(spot, { lat: 47.3031, lng: -121.8 })).toBeCloseTo(90, 0);
    expect(compassPoint(359)).toBe("N");
    expect(compassPoint(225)).toBe("SW");
    expect(describeOldFeatureDistance({ distanceM: 30, bearingDeg: 0 })).toBe("Right at your spot");
    expect(describeOldFeatureDistance({ distanceM: 1609.344, bearingDeg: 45 })).toBe("1.0 mi NE");
    expect(describeOldFeatureDistance({ distanceM: 100, bearingDeg: 180 })).toBe("330 ft S");
  });
});
