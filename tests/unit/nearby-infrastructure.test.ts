import { distanceToElementKm } from "@/lib/field-access";
import {
  buildInfrastructureQuery,
  fetchNearbyInfrastructure,
  NEAREST_RADII_M,
  readInfrastructure,
} from "@/lib/nearby-infrastructure";
import type { OverpassElement, OverpassJson } from "@/lib/overpass";

const HOUSTON = { lat: 29.76, lng: -95.37 };
const KM_LAT = 1 / 111.195;
const KM_LNG = KM_LAT / Math.cos((HOUSTON.lat * Math.PI) / 180);
let nextId = 1;

/** A point or line around Houston, in km east and north of the spot. */
function mapped(tags: Record<string, string>, ...points: Array<[east: number, north: number]>): OverpassElement {
  const geometry = points.map(([east, north]) => ({
    lat: HOUSTON.lat + north * KM_LAT,
    lon: HOUSTON.lng + east * KM_LNG,
  }));
  nextId += 1;
  return points.length === 1
    ? { type: "node", id: nextId, ...geometry[0], tags }
    : { type: "way", id: nextId, geometry, tags };
}
const line = (tags: Record<string, string>, km: number) => mapped(tags, [km, -0.1], [km, 0.1]);
const place = (tags: Record<string, string>) => mapped(tags, [3, 3]);
const area = (tags: Record<string, string>) => mapped(tags, [3, 3], [3.2, 3], [3.2, 3.2], [3, 3]);

/**
 * Runs the query the way Overpass would, for the few statements it uses. It
 * refuses anything it doesn't know, so a slip in the query fails the test.
 */
function runOverpass(query: string, world: OverpassElement[]): OverpassJson & { searches: string[] } {
  const sets: Record<string, OverpassElement[]> = {};
  const output: OverpassElement[] = [];
  const searches: string[] = [];
  let rest = query;
  const take = (pattern: RegExp) => {
    const match = new RegExp(`^\\s*(?:${pattern.source})`).exec(rest);
    if (match) rest = rest.slice(match[0].length);
    return match;
  };
  const must = (pattern: RegExp) => {
    const match = take(pattern);
    if (!match) throw new Error(`Overpass would stop at: ${rest.trim().slice(0, 120)}`);
    return match;
  };
  const read = (name: string) => {
    if (!sets[name]) throw new Error(`set .${name} is used before it is filled`);
    return sets[name];
  };
  const select = (run: boolean): OverpassElement[] => {
    const named = take(/\.(\w+);/);
    if (named) return run ? read(named[1]) : [];
    const [text, type, from, key, op, value, filter] = must(
      /(node|way)(?:\.(\w+))?(?:\["(\w+)"(?:(=|~)"([^"]*)")?\])?(?:\(([^()]*)\))?/,
    );
    if (!from && !filter) throw new Error(`searches the whole planet: ${text}`);
    if (!run) return [];
    searches.push(text.trim());
    const around = /^around:(\d+),([-\d.]+),([-\d.]+)$/.exec(filter ?? "");
    const box = filter?.split(",").map(Number) ?? [];
    return (from ? read(from) : world).filter((element) => {
      const tag = element.tags?.[key];
      if (element.type !== type) return false;
      if (key && tag === undefined) return false;
      if (op === "=" && tag !== value) return false;
      if (op === "~" && !new RegExp(value).test(tag!)) return false;
      if (around) {
        const km = distanceToElementKm({ lat: Number(around[2]), lng: Number(around[3]) }, element);
        return km !== null && km * 1000 <= Number(around[1]);
      }
      if (!filter) return true;
      const points = element.geometry ?? [{ lat: element.lat!, lon: element.lon! }];
      return points.some((p) => p!.lat >= box[0] && p!.lon >= box[1] && p!.lat <= box[2] && p!.lon <= box[3]);
    });
  };
  const statement = (run: boolean) => {
    const condition = take(/if \((\w+)\.count\(ways\) == 0\) \{/);
    if (condition) {
      const yes = run && read(condition[1]).filter((element) => element.type === "way").length === 0;
      while (!take(/\}/)) statement(yes);
      return;
    }
    if (take(/out count;/)) {
      output.push({ type: "count", id: 0, tags: { total: String(read("_").length) } });
      return;
    }
    if (take(/out tags geom qt;/)) {
      output.push(...read("_"));
      return;
    }
    let found: OverpassElement[] = [];
    if (take(/\(/)) {
      while (!take(/\)/)) {
        found.push(...select(run));
        take(/;/);
      }
      found = [...new Set(found)];
    } else {
      found = select(run);
    }
    const [, name = "_"] = must(/(?:->\.(\w+))?;/);
    if (run) sets[name] = found;
  };
  must(/\[out:json\]\[timeout:\d+\];/);
  while (rest.trim()) statement(true);
  return { elements: output, searches };
}

function look(world: OverpassElement[], countRadiusKm: number | null = 8) {
  const answer = runOverpass(buildInfrastructureQuery(HOUSTON, countRadiusKm), world);
  return { ...readInfrastructure(HOUSTON, answer, countRadiusKm !== null), answer };
}

describe("the nearest road, water and power line", () => {
  it("is measured along the line, and only a road counts as a road", () => {
    const { nearestRoad, nearestWater, nearestPower, answer } = look([
      place({ highway: "street_lamp" }),
      mapped({ highway: "crossing" }, [0.01, 0]),
      line({ highway: "footway", name: "Bayou path" }, 0.05),
      // 20 km long: its middle is far off, but it passes 0.3 km from the spot.
      mapped({ highway: "motorway", ref: "I 45" }, [0.3, -1], [0.3, 19]),
      line({ highway: "service" }, 0.4),
      line({ waterway: "stream", name: "Buffalo Bayou" }, 0.9),
      line({ waterway: "dam", name: "A dam" }, 0.2),
      line({ power: "minor_line" }, 2.2),
    ]);
    expect(nearestRoad).toEqual({ name: "I 45", kind: "motorway", distanceKm: 0.3 });
    expect(nearestWater).toEqual({ name: "Buffalo Bayou", kind: "stream", distanceKm: 0.9 });
    expect(nearestPower).toEqual({ name: null, kind: "minor_line", distanceKm: 2.2 });
    expect(answer.elements!.filter((element) => element.tags?.highway === "street_lamp")).toEqual([]);
  });

  it("stops at the first ring that has one, so a city answers from half a kilometer", () => {
    const city = Array.from({ length: 300 }, (_, i) => line({ highway: "residential" }, i / 40));
    const { nearestRoad, answer } = look([...city, line({ waterway: "river" }, 0.1), line({ power: "line" }, 0.1)]);
    expect(nearestRoad?.distanceKm).toBe(0);
    expect(answer.searches.filter((text) => text.includes("around:"))).toHaveLength(4);
    expect(answer.elements!.filter((element) => element.tags?.highway).length).toBeLessThan(25);
  });

  it.each([0.4, 1.1, 2.4, 4.9, 7.9, 9.5, 11.9])("finds a lone road %s km off", (km) => {
    expect(look([line({ highway: "track" }, km), line({ highway: "primary" }, km + 0.05)]).nearestRoad).toMatchObject({
      kind: "track",
      distanceKm: km,
    });
  });

  it("says none when nothing is mapped within 12 km", () => {
    expect(NEAREST_RADII_M.at(-1)).toBe(12_000);
    expect(look([line({ highway: "track" }, 13)]).nearestRoad).toBeNull();
  });

  it("is at the water in the middle of a lake, not at its shore's distance", () => {
    const lake = mapped({ natural: "water", name: "Big Lake" }, [-3, -3], [3, -3], [3, 3], [-3, 3], [-3, -3]);
    expect(look([lake]).nearestWater).toEqual({ name: "Big Lake", kind: null, distanceKm: 0 });
  });
});

describe("the counts", () => {
  it("count the same things the cards always named", () => {
    const { counts } = look([
      ...["school", "college", "university", "kindergarten"].map((amenity) => place({ amenity })),
      ...["hospital", "clinic", "doctors", "pharmacy"].map((amenity) => area({ amenity })),
      ...["restaurant", "cafe", "fast_food", "bar", "pub"].map((amenity) => place({ amenity })),
      place({ amenity: "bus_station" }),
      place({ amenity: "ferry_terminal" }),
      // One stop with two tags is one stop.
      place({ highway: "bus_stop", public_transport: "platform" }),
      place({ railway: "tram_stop" }),
      place({ railway: "level_crossing" }),
      area({ leisure: "park" }),
      place({ leisure: "park" }),
      place({ highway: "trailhead" }),
      place({ shop: "bakery" }),
      area({ office: "lawyer" }),
      place({ tourism: "museum" }),
      place({ tourism: "viewpoint" }),
      area({ landuse: "retail" }),
      place({ amenity: "bench" }),
      place({ amenity: "restaurant_supply" }),
    ]);
    expect(counts).toMatchObject({
      schoolCount: 4,
      healthcareCount: 4,
      foodAndDrinkCount: 5,
      transitStopCount: 4,
      parkCount: 2,
      trailheadCount: 1,
      commercialCount: 4,
    });
  });

  it("sort mapped ground into the same four kinds as before", () => {
    const { counts } = look([
      ...["water", "wood", "scrub", "wetland", "grassland", "heath", "bare_rock", "beach", "sand"].map((natural) =>
        area({ natural }),
      ),
      ...["reservoir", "basin", "forest", "meadow", "farmland", "orchard", "vineyard"].map((landuse) =>
        area({ landuse }),
      ),
      ...["residential", "commercial", "retail", "education", "railway"].map((landuse) => area({ landuse })),
      ...["industrial", "quarry", "construction", "brownfield", "cemetery"].map((landuse) => area({ landuse })),
      // Tagged twice, counted once.
      area({ natural: "wood", landuse: "forest" }),
      line({ waterway: "river" }, 2),
      area({ leisure: "park" }),
      place({ natural: "tree" }),
    ]);
    expect(counts).toMatchObject({
      waterCover: 4,
      vegetationCover: 12,
      urbanCover: 5,
      barrenIndustrialCover: 7,
    });
  });

  it("cover only the box that was asked for", () => {
    const world = [mapped({ shop: "bakery" }, [7, 0]), mapped({ shop: "bakery" }, [9, 0])];
    expect(look(world).counts.commercialCount).toBe(1);
    expect(look(world, 5).counts.commercialCount).toBe(0);
  });

  it("are left out when only the nearest features are needed", () => {
    const query = buildInfrastructureQuery(HOUSTON, null);
    expect(query).not.toContain("count;");
    expect(query).not.toContain("landuse");
  });

  it("refuse an answer that lost some of them instead of calling them zero", () => {
    expect(() => readInfrastructure(HOUSTON, { elements: [] }, true)).toThrow("without all of the counts");
  });
});

it("asks for everything in one request that a busy server can drop after 10 seconds", async () => {
  const sent: string[] = [];
  const fetchImpl = jest.fn(async (_url: unknown, init?: RequestInit) => {
    const query = decodeURIComponent(String(init?.body).slice("data=".length));
    sent.push(query);
    return new Response(JSON.stringify(runOverpass(query, [line({ highway: "track" }, 3)])));
  });
  const found = await fetchNearbyInfrastructure(HOUSTON, 8, { fetchImpl: fetchImpl as unknown as typeof fetch });
  expect(found.nearestRoad?.distanceKm).toBe(3);
  expect(found.counts.parkCount).toBe(0);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatch(/^\[out:json\]\[timeout:10\];/);
  expect(sent[0]).not.toContain("BOX");
  // Street lamps and crossings are nodes with a highway tag: millions of them.
  expect(sent[0]).not.toContain('node["highway"](');
});
