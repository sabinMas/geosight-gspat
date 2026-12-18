import { findSaddles } from "@/lib/saddles";

function grid(size: number, spacing: number, f: (eastM: number, northM: number) => number): number[] {
  const c = (size - 1) / 2;
  const out: number[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      out.push(f((col - c) * spacing, (c - row) * spacing));
    }
  }
  return out;
}

describe("findSaddles", () => {
  it("finds the saddle of a horse-saddle surface", () => {
    // Rises to the east and west, falls to the north and south.
    const values = grid(41, 20, (e, n) => 500 + 0.002 * (e * e - n * n));
    const saddles = findSaddles(values, 41, 20);
    expect(saddles).toHaveLength(1);
    expect(saddles[0].distanceM).toBeLessThan(30);
    expect(saddles[0].elevationM).toBeCloseTo(500, 0);
  });

  it("places an off-center saddle with its bearing", () => {
    const values = grid(41, 20, (e, n) => 500 + 0.002 * ((e - 200) ** 2 - (n - 200) ** 2));
    const [saddle] = findSaddles(values, 41, 20);
    expect(saddle.distanceM).toBeCloseTo(Math.hypot(200, 200), -1);
    expect(saddle.bearingDeg).toBeCloseTo(45, 0);
  });

  it("finds a wide, gentle pass with the larger ring", () => {
    // Too gentle to show within 60 m, clear within 160 m.
    const values = grid(41, 20, (e, n) => 500 + 0.0005 * (e * e - n * n));
    const saddles = findSaddles(values, 41, 20);
    expect(saddles).toHaveLength(1);
    expect(saddles[0].distanceM).toBeLessThan(30);
  });

  it("finds none on a peak, a plain slope or a straight ridge", () => {
    expect(findSaddles(grid(41, 20, (e, n) => 900 - Math.hypot(e, n) * 0.3), 41, 20)).toEqual([]);
    expect(findSaddles(grid(41, 20, (e) => 500 + e * 0.2), 41, 20)).toEqual([]);
    expect(findSaddles(grid(41, 20, (e) => 500 - Math.abs(e) * 0.3), 41, 20)).toEqual([]);
  });

  it("ignores small bumps and missing cells", () => {
    const tiny = grid(41, 20, (e, n) => 500 + 0.0002 * (e * e - n * n));
    expect(findSaddles(tiny, 41, 20).every((s) => s.distanceM > 200)).toBe(true);
    const holes: (number | null)[] = grid(41, 20, (e, n) => 500 + 0.002 * (e * e - n * n));
    holes[20 * 41 + 20] = null;
    expect(() => findSaddles(holes, 41, 20)).not.toThrow();
    expect(findSaddles([], 41, 20)).toEqual([]);
  });
});
