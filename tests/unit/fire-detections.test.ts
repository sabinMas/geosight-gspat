import { countNearbyHeatSpots, describeHeatSpots } from "@/lib/fire-detections";

const reading = (count: number | null, nearestKm: number | null, bearing: number | null = null) => ({
  activeFireCount7d: count,
  activeFireRadiusKm: 50,
  nearestFireKm: nearestKm,
  nearestFireBearingDeg: bearing,
});

describe("describeHeatSpots", () => {
  it("says the radius and how far the nearest one is, in miles on the phone", () => {
    const summary = describeHeatSpots(reading(12, 19.3, 315), "mi");
    expect(summary?.value).toBe("12");
    expect(summary?.detail).toBe("Satellite heat spots within about 30 mi, last 5 days. Nearest 12 mi NW.");
  });

  it("does not call every heat spot a fire", () => {
    const sentence = describeHeatSpots(reading(40, 6.4, 90), "km")?.sentence;
    expect(sentence).toMatch(/40 heat spots within 50 km/);
    expect(sentence).toMatch(/gas flares/);
    expect(sentence).not.toMatch(/active fire/i);
  });

  it("still gives the nearest when none is close", () => {
    const summary = describeHeatSpots(reading(0, 112.6, 45), "mi");
    expect(summary?.value).toBe("None seen");
    expect(summary?.detail).toMatch(/Nearest 70 mi NE\./);
  });

  it("doesn't put a counted one outside its own circle", () => {
    expect(describeHeatSpots(reading(3, 49.9, 0), "mi")?.detail).toBe(
      "Satellite heat spots within about 30 mi, last 5 days. Nearest about 30 mi N.",
    );
    expect(describeHeatSpots(reading(0, 50.4, 0), "mi")?.detail).toContain("Nearest 31 mi N.");
  });

  it("says how far it looked when it found nothing", () => {
    expect(describeHeatSpots(reading(0, null), "mi")?.detail).toMatch(/None within about 90 mi either/);
  });

  it("is null, not none, when the check failed", () => {
    expect(describeHeatSpots(reading(null, null), "mi")).toBeNull();
  });
});

describe("briefs saved with the old wide count", () => {
  const old = (count: number, nearestKm: number | null) => ({ activeFireCount7d: count, nearestFireKm: nearestKm });

  it("does not show 94 fires across two states as nearby", () => {
    expect(countNearbyHeatSpots(old(94, 212))).toEqual({ count: 0, atLeast: false });
    expect(describeHeatSpots(old(94, 212), "mi")?.value).toBe("None seen");
  });

  it("only says there is at least one when the nearest is close", () => {
    expect(describeHeatSpots(old(1473, 6.4), "mi")?.value).toBe("1 or more");
  });
});
