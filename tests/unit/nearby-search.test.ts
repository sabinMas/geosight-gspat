import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NearbyPlacesList } from "@/components/Results/NearbyPlacesList";
import {
  NEARBY_OUTPUT_LIMIT,
  buildNearbyQuery,
  fetchNearbyPlaces,
  locateElement,
  nextRadiusIndex,
} from "@/lib/nearby-search";
import type { OverpassElement } from "@/lib/overpass";

const SEATTLE = { lat: 47.6, lng: -122.3 };
const KM = 1 / 111.19;

/** A named node this many km north of the spot. */
const node = (id: number, km: number, tags: Record<string, string> = {}): OverpassElement => ({
  id, type: "node", lat: SEATTLE.lat + km * KM, lon: SEATTLE.lng, tags: { name: `Place ${id}`, ...tags },
});

/** The search radius in km, from the box in the query. */
const radiusOf = (query: string) => {
  const [south, , north] = query.match(/\]\((-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+)\)/)![1].split(",").map(Number);
  return Math.round((((north - south) / 2) * 111_000) / 100) / 10;
};

/** An Overpass stand-in: everything on its map inside the box, in id order, cut off at the limit. */
function fakeOverpass(map: OverpassElement[], failAfter = Infinity) {
  const asked: number[] = [];
  const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const query = decodeURIComponent(String(init?.body).slice("data=".length));
    if (asked.length >= failAfter) return new Response("busy", { status: 504 });
    const radius = radiusOf(query);
    asked.push(radius);
    const elements = map
      .filter((element) => Math.abs((element.lat ?? 0) - SEATTLE.lat) / KM <= radius)
      .sort((a, b) => a.id - b.id)
      .slice(0, NEARBY_OUTPUT_LIMIT);
    return new Response(JSON.stringify({ elements }));
  });
  return { asked, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const names = (places: Array<{ name: string }>) => places.map((place) => place.name);

describe("fetchNearbyPlaces", () => {
  beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it("lists the nearest in a city, not the first ones by id, with one query", async () => {
    // 200 restaurants within 1 km, where the nearest have the highest ids.
    const city = Array.from({ length: 200 }, (_, i) => node(i + 1, 0.99 - i * 0.004));
    const { asked, fetchImpl } = fakeOverpass(city);
    const places = await fetchNearbyPlaces(SEATTLE, "Seattle", "restaurant", { fetchImpl });
    expect(names(places)).toEqual([200, 199, 198, 197, 196, 195, 194, 193].map((id) => `Place ${id}`));
    expect(asked).toEqual([1]);
  });

  it("narrows once when even the small search was cut off", async () => {
    // So dense that the 1 km answer is full of farther places with low ids.
    const dense = [
      ...Array.from({ length: NEARBY_OUTPUT_LIMIT + 200 }, (_, i) => node(i + 1, 0.5 + (i % 100) * 0.004)),
      ...Array.from({ length: 9 }, (_, i) => node(5_000 + i, 0.05 + i * 0.01)),
    ];
    const { asked, fetchImpl } = fakeOverpass(dense);
    const places = await fetchNearbyPlaces(SEATTLE, "Tokyo", "restaurant", { fetchImpl });
    expect(asked).toEqual([1, 0.3]);
    expect(places[0].name).toBe("Place 5000");
    expect(places).toHaveLength(8);
  });

  it("widens straight to the full distance when nothing is close", async () => {
    const { asked, fetchImpl } = fakeOverpass([node(1, 12), node(2, 15)]);
    const places = await fetchNearbyPlaces(SEATTLE, "Cascades", "landmark", { fetchImpl });
    expect(names(places)).toEqual(["Place 1", "Place 2"]);
    expect(asked).toEqual([2, 16]);
  });

  it("widens one step when a few were close", async () => {
    const { asked, fetchImpl } = fakeOverpass(Array.from({ length: 30 }, (_, i) => node(i + 1, 1 + i * 0.3)));
    const places = await fetchNearbyPlaces(SEATTLE, "Suburb", "landmark", { fetchImpl });
    expect(asked).toEqual([2, 6]);
    expect(names(places)[0]).toBe("Place 1");
    expect(places).toHaveLength(8);
  });

  it("returns an empty list only after the widest search answered", async () => {
    await expect(fetchNearbyPlaces(SEATTLE, "Sea", "landmark", { fetchImpl: fakeOverpass([]).fetchImpl })).resolves.toEqual([]);
    const { fetchImpl } = fakeOverpass([], 1);
    await expect(fetchNearbyPlaces(SEATTLE, "Sea", "landmark", { fetchImpl, hedgeMs: 1 })).rejects.toThrow();
  });

  it("keeps the close places when the wider search fails", async () => {
    const { fetchImpl } = fakeOverpass([node(1, 1), node(2, 5)], 1);
    await expect(fetchNearbyPlaces(SEATTLE, "Town", "landmark", { fetchImpl, hedgeMs: 1 })).resolves.toMatchObject([
      { name: "Place 1" },
    ]);
  });

  it("gives up on time and doesn't start another query near the end", async () => {
    const hangs = jest.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const started = Date.now();
    await expect(
      fetchNearbyPlaces(SEATTLE, "Slow", "landmark", { fetchImpl: hangs as unknown as typeof fetch, budgetMs: 60 }),
    ).rejects.toThrow(/out of time/);
    expect(Date.now() - started).toBeLessThan(1_000);

    const quick = fakeOverpass([node(1, 1)]);
    const places = await fetchNearbyPlaces(SEATTLE, "Late", "landmark", { fetchImpl: quick.fetchImpl, budgetMs: 3_000 });
    expect(quick.asked).toEqual([2]);
    expect(places).toHaveLength(1);
  });
});

describe("nextRadiusIndex", () => {
  const radii = [600, 2_000, 6_000, 16_000];
  it("stops at a full list, at the widest search, and between a complete and a cut-off one", () => {
    expect(nextRadiusIndex(radii, { index: 1, count: 8 }, null)).toBeNull();
    expect(nextRadiusIndex(radii, { index: 3, count: 2 }, null)).toBeNull();
    expect(nextRadiusIndex(radii, { index: 0, count: 2 }, 1)).toBeNull();
    expect(nextRadiusIndex(radii, null, 0)).toBeNull();
  });
  it("goes further the fewer it found", () => {
    expect(nextRadiusIndex(radii, { index: 1, count: 5 }, null)).toBe(2);
    expect(nextRadiusIndex(radii, { index: 1, count: 1 }, null)).toBe(3);
    expect(nextRadiusIndex(radii, { index: 1, count: 0 }, 3)).toBe(2);
  });
});

describe("the query", () => {
  it("looks for whole words and never for two bare tags at once", () => {
    const landmark = buildNearbyQuery("landmark", SEATTLE, 2_000);
    expect(landmark).not.toContain('["historic"]["name"]');
    expect(landmark).toContain('way["leisure"="park"]["name"]');
    // "pub" used to match public_building and public_bath.
    expect(buildNearbyQuery("restaurant", SEATTLE, 1_000)).toContain('"^(restaurant|cafe|fast_food|bar|pub)$"');
    expect(buildNearbyQuery("trail", SEATTLE, 4_000)).toContain('relation["route"="hiking"]["name"]');
  });
});

describe("locateElement", () => {
  const at = (northKm: number, eastKm: number) => ({
    lat: SEATTLE.lat + northKm * KM,
    lon: SEATTLE.lng + (eastKm * KM) / Math.cos((SEATTLE.lat * Math.PI) / 180),
  });
  const km = (c: { lat: number; lng: number }) => Math.abs(c.lat - SEATTLE.lat) / KM;

  it("measures to the closest part of a trail, not its middle", () => {
    const trail: OverpassElement = { id: 1, type: "way", geometry: [at(1, -2), at(1, 2), at(9, 2)], tags: { highway: "path" } };
    expect(km(locateElement(SEATTLE, trail)!.nearest)).toBeCloseTo(1, 2);
  });

  it("reads a long route from the parts inside the box", () => {
    const route: OverpassElement = {
      id: 2, type: "relation", tags: { route: "hiking" },
      members: [{ geometry: [at(6, 0), at(8, 0)] }, { geometry: [null, at(2, 0), at(3, 0)] }, {}],
    };
    expect(km(locateElement(SEATTLE, route)!.nearest)).toBeCloseTo(2, 2);
  });

  it("counts a park you're standing in as right here", () => {
    const park: OverpassElement = {
      id: 3, type: "way", tags: { leisure: "park" },
      geometry: [at(-1, -1), at(-1, 3), at(5, 3), at(5, -1), at(-1, -1)],
    };
    const where = locateElement(SEATTLE, park)!;
    expect(where.nearest).toEqual(SEATTLE);
    expect(km(where.coordinates)).toBeCloseTo(2, 1);
  });
});

describe("the nearby card", () => {
  const render = (props: { source: "live" | "unavailable"; error?: string | null; loading?: boolean }) =>
    renderToStaticMarkup(
      createElement(NearbyPlacesList, {
        category: "trail", categories: [{ value: "trail", label: "Trails" }], places: [], onCategoryChange: () => undefined, ...props,
      }),
    );

  it("says it's asking only while it asks", () => {
    expect(render({ source: "unavailable", loading: true })).toContain("Asking OpenStreetMap");
    const noPlace = render({ source: "unavailable" });
    expect(noPlace).not.toContain("Asking");
    expect(noPlace).toContain("Pick a place");
  });

  it("tells an empty map apart from no answer", () => {
    const empty = render({ source: "live" });
    expect(empty).toContain("Nothing mapped in this category near here");
    const failed = render({ source: "unavailable", error: "OpenStreetMap didn't answer just now." });
    expect(failed).toContain("Couldn&#x27;t look up nearby places just now");
    expect(failed).not.toContain("Nothing mapped");
    expect(failed).not.toContain("0 result");
  });
});
