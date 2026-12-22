import {
  ORBIT_DEFAULT_RANGE_M,
  ORBIT_LAP_SECONDS,
  ORBIT_MAX_RANGE_M,
  ORBIT_MIN_RANGE_M,
  orbitHeadingDegrees,
  orbitRangeMeters,
} from "@/lib/orbit";

describe("orbit flyover", () => {
  it("starts at the camera's heading and turns once per lap", () => {
    expect(orbitHeadingDegrees(90, 0)).toBe(90);
    expect(orbitHeadingDegrees(0, (ORBIT_LAP_SECONDS * 1000) / 4)).toBeCloseTo(90);
    expect(orbitHeadingDegrees(0, ORBIT_LAP_SECONDS * 1000)).toBeCloseTo(0);
  });

  it("keeps the heading between 0 and 360", () => {
    expect(orbitHeadingDegrees(350, (ORBIT_LAP_SECONDS * 1000) / 18)).toBeCloseTo(10);
    expect(orbitHeadingDegrees(-30, 0)).toBe(330);
  });

  it("circles at the current distance when it's sensible", () => {
    expect(orbitRangeMeters(4_000)).toBe(4_000);
    expect(orbitRangeMeters(50)).toBe(ORBIT_MIN_RANGE_M);
    expect(orbitRangeMeters(2_000_000)).toBe(ORBIT_MAX_RANGE_M);
    expect(orbitRangeMeters(null)).toBe(ORBIT_DEFAULT_RANGE_M);
    expect(orbitRangeMeters(Number.NaN)).toBe(ORBIT_DEFAULT_RANGE_M);
  });
});
