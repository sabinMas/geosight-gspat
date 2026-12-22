import {
  DISCOVERY_CATEGORIES,
  LIDAR_DISCOVERIES,
  discoveriesIn,
  discoveryHref,
  pickDiscovery,
} from "@/lib/lidar-discoveries";
import { isInsideUs3depBounds } from "@/lib/map-layers";
import { DEMO_SCENARIOS } from "@/lib/demo-scenarios";

describe("LiDAR discoveries", () => {
  it("has unique ids and real coordinates inside 3DEP coverage", () => {
    const ids = new Set(LIDAR_DISCOVERIES.map((d) => d.id));
    expect(ids.size).toBe(LIDAR_DISCOVERIES.length);
    for (const d of LIDAR_DISCOVERIES) {
      expect(Number.isFinite(d.lat) && Number.isFinite(d.lng)).toBe(true);
      expect(isInsideUs3depBounds(d.lat, d.lng)).toBe(true);
      expect(d.shows.length).toBeGreaterThan(20);
      expect(d.lookFor.length).toBeGreaterThan(20);
      expect(d.source).not.toBe("");
    }
  });

  it("puts every place in a listed category, and every category has places", () => {
    const categories = new Set(DISCOVERY_CATEGORIES.map((c) => c.id));
    for (const d of LIDAR_DISCOVERIES) expect(categories.has(d.category)).toBe(true);
    for (const c of DISCOVERY_CATEGORIES) expect(discoveriesIn(c.id).length).toBeGreaterThan(0);
    expect(discoveriesIn("all")).toHaveLength(LIDAR_DISCOVERIES.length);
  });

  it("only links demos that exist", () => {
    const demos = new Set(DEMO_SCENARIOS.map((s) => s.id));
    for (const d of LIDAR_DISCOVERIES) {
      if (d.demoScenarioId) expect(demos.has(d.demoScenarioId)).toBe(true);
    }
  });

  it("opens the explorer on the spot, in the Discover tab, in the view asked for", () => {
    const helens = LIDAR_DISCOVERIES.find((d) => d.id === "mount-st-helens");
    if (!helens) throw new Error("missing");
    const url = new URL(discoveryHref(helens, "3d"), "https://example.test");
    expect(url.pathname).toBe("/explore");
    expect(url.searchParams.get("lat")).toBe("46.1912");
    expect(url.searchParams.get("lng")).toBe("-122.1944");
    expect(url.searchParams.get("lens")).toBe("general-explore");
    expect(url.searchParams.get("location")).toBe("Mount St. Helens crater");
    expect(url.searchParams.get("view")).toBe("3d");
    expect(new URL(discoveryHref(helens, "2d"), "https://example.test").searchParams.get("view")).toBe("2d");
  });

  it("surprise me never repeats the place just shown", () => {
    const first = LIDAR_DISCOVERIES[0];
    for (const r of [0, 0.25, 0.5, 0.999999]) {
      expect(pickDiscovery(r, first.id).id).not.toBe(first.id);
    }
    expect(pickDiscovery(1).id).toBe(LIDAR_DISCOVERIES[LIDAR_DISCOVERIES.length - 1].id);
  });
});
