import { computeViewshed } from "@/lib/viewshed";

function grid(size: number, spacing: number, f: (eastM: number, northM: number) => number): (number | null)[] {
  const c = (size - 1) / 2;
  const out: number[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      out.push(f((col - c) * spacing, (c - row) * spacing));
    }
  }
  return out;
}

describe("computeViewshed", () => {
  it("sees everything on flat ground and from a hilltop", () => {
    for (const f of [() => 500, (e: number, n: number) => 900 - Math.hypot(e, n) * 0.2]) {
      const view = computeViewshed(grid(41, 20, f), 41, 20)!;
      expect(view.visibleShare).toBeGreaterThan(0.99);
      expect(view.sectors.every((s) => s.reachesEdge)).toBe(true);
      expect(view.radiusM).toBe(400);
    }
  });

  it("stops at a wall to the east and stays open to the west", () => {
    const view = computeViewshed(grid(41, 20, (e) => (e >= 100 ? 600 : 500)), 41, 20)!;
    const east = view.sectors.find((s) => s.sector === "E")!;
    const west = view.sectors.find((s) => s.sector === "W")!;
    expect(east.reachesEdge).toBe(false);
    expect(east.farthestM).toBeLessThanOrEqual(120);
    expect(west.reachesEdge).toBe(true);
    expect(view.visibleShare).toBeLessThan(0.75);
  });

  it("hides the far side of a ridge but sees the ridge itself", () => {
    // A ridge 200 m north, then ground dropping away behind it.
    const view = computeViewshed(
      grid(41, 20, (_e, n) => (n < 200 ? 500 : n < 240 ? 540 : 480)),
      41,
      20,
    )!;
    const north = view.sectors.find((s) => s.sector === "N")!;
    expect(north.farthestM).toBeGreaterThanOrEqual(200);
    expect(north.reachesEdge).toBe(false);
    expect(view.visibleShare).toBeLessThan(0.99);
  });

  it("returns null without ground at the spot", () => {
    const values = grid(41, 20, () => 500);
    values[20 * 41 + 20] = null;
    expect(computeViewshed(values, 41, 20)).toBeNull();
    expect(computeViewshed([], 41, 20)).toBeNull();
  });
});
