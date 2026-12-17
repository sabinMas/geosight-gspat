import {
  buildFieldAccessQuery,
  distanceToElementKm,
  mergeFieldAccess,
  needsFieldAccess,
  summarizeFieldAccess,
} from "@/lib/field-access";
import type { OverpassElement } from "@/lib/overpass";
import type { GeodataResult } from "@/types";

const center = { lat: 47.0, lng: -121.0 };
// About 111 m per 0.001° of latitude.
const north = (meters: number) => center.lat + meters / 111_195;

function way(id: number, tags: Record<string, string>, points: Array<[number, number]>): OverpassElement {
  return { id, type: "way", tags, geometry: points.map(([lat, lon]) => ({ lat, lon })) };
}

describe("field access", () => {
  it("measures to the closest point on a line, not its middle", () => {
    // A long east-west road 500 m north whose midpoint is far to the east.
    const road = way(1, { highway: "track" }, [
      [north(500), -121.01],
      [north(500), -120.9],
    ]);
    expect(distanceToElementKm(center, road)).toBeCloseTo(0.5, 2);
  });

  it("picks the nearest road, trail and water and counts trailheads", () => {
    const summary = summarizeFieldAccess(
      center,
      [
        way(1, { highway: "tertiary", name: "Far Road" }, [[north(1500), -121.01], [north(1500), -120.99]]),
        way(2, { highway: "track", ref: "FR 5800" }, [[north(300), -121.01], [north(300), -120.99]]),
        way(3, { highway: "path" }, [[north(150), -121.01], [north(150), -120.99]]),
        way(4, { waterway: "stream", name: "Granite Creek" }, [[north(800), -121.01], [north(800), -120.99]]),
        { id: 5, type: "node", lat: north(4000), lon: -121, tags: { highway: "trailhead" } },
        { id: 6, type: "node", lat: north(6000), lon: -121, tags: { highway: "trailhead" } },
        way(7, { highway: "path" }, [[north(2500), -121.01], [north(2500), -120.99]]),
      ],
      "2026-12-17T00:00:00Z",
    );
    expect(summary.nearestRoad).toEqual({ name: "FR 5800", kind: "track", distanceKm: 0.3 });
    expect(summary.nearestTrail).toEqual({ name: null, kind: "path", distanceKm: 0.15 });
    expect(summary.nearestWater?.name).toBe("Granite Creek");
    expect(summary.trailheadCount).toBe(2);
  });

  it("reports nothing found when the area is empty", () => {
    const summary = summarizeFieldAccess(center, []);
    expect(summary.nearestRoad).toBeNull();
    expect(summary.nearestTrail).toBeNull();
    expect(summary.trailheadCount).toBe(0);
  });

  it("keeps the server's answer when the lookup found nothing nearby", () => {
    const geodata = {
      nearestRoad: { name: "Highway 2", distanceKm: 4.2 },
      nearestWaterBody: { name: "Lake", distanceKm: 3 },
      amenities: { trailheadCount: null },
    } as unknown as GeodataResult;
    expect(needsFieldAccess(geodata)).toBe(true);
    const merged = mergeFieldAccess(geodata, summarizeFieldAccess(center, [
      way(3, { waterway: "river", name: "Skykomish River" }, [[north(200), -121.01], [north(200), -120.99]]),
    ]));
    expect(merged.nearestRoad).toEqual({ name: "Highway 2", distanceKm: 4.2 });
    expect(merged.nearestWaterBody).toEqual({ name: "Skykomish River", distanceKm: 0.2 });
    expect(merged.amenities.trailheadCount).toBe(0);
    expect(needsFieldAccess(merged)).toBe(false);
  });

  it("asks Overpass for geometry around the spot", () => {
    const query = buildFieldAccessQuery(center);
    expect(query).toContain("around:2000,47.000000,-121.000000");
    expect(query).toContain("out tags geom qt;");
  });
});
