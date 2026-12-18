import {
  buildWalkingRings,
  circleRing,
  describeWalkingPace,
  toblerKmh,
  walkingPaceKmh,
  walkingRingLabels,
} from "@/lib/walking-rings";

describe("walking rings", () => {
  it("uses Tobler's pace on flat ground", () => {
    expect(toblerKmh(0)).toBeCloseTo(5.04, 2);
    expect(walkingPaceKmh(0)).toBeCloseTo(5.04, 2);
    expect(walkingPaceKmh(null)).toBeCloseTo(5.04, 2);
  });

  it("slows down on steep ground", () => {
    expect(walkingPaceKmh(20)).toBeLessThan(walkingPaceKmh(5));
    expect(walkingPaceKmh(-20)).toBeCloseTo(walkingPaceKmh(20), 6);
  });

  it("builds a closed ring at the right distance", () => {
    const center = { lat: 47.3, lng: -121.97 };
    const ring = circleRing(center, 1.11332, 8);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(ring[0][1] - center.lat).toBeCloseTo(0.01, 4);
  });

  it("makes one line per ring, smallest first", () => {
    const fc = buildWalkingRings({ lat: 47.3, lng: -121.97 }, 3);
    expect(fc.features.map((f) => f.properties?.minutes)).toEqual([15, 30, 60]);
  });

  it("labels rings in miles and describes the pace", () => {
    expect(walkingRingLabels(0)).toEqual(["15 min ≈ 0.8 mi", "30 min ≈ 1.6 mi", "60 min ≈ 3.1 mi"]);
    expect(describeWalkingPace(12.4)).toContain("12° slope at your spot");
    expect(describeWalkingPace(null)).toContain("flat ground");
  });
});
