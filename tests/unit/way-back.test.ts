import {
  accuracyCircle,
  arrowRotation,
  headingFromOrientation,
  bearingDeg,
  compassPoint,
  describeAccuracy,
  describeDistance,
  describeWayToSpot,
  distanceKm,
  type UserFix,
} from "@/lib/way-back";

const fix = (lat: number, lng: number, accuracyM: number | null = 10): UserFix => ({
  lat,
  lng,
  accuracyM,
  headingDeg: null,
  at: 0,
});

describe("way back to the spot", () => {
  it("measures distance on the ground", () => {
    // One hundredth of a degree of latitude is about 1.11 km.
    expect(distanceKm({ lat: 47, lng: -121 }, { lat: 47.01, lng: -121 })).toBeCloseTo(1.112, 2);
    expect(distanceKm({ lat: 47, lng: -121 }, { lat: 47, lng: -121 })).toBe(0);
  });

  it("gives the bearing clockwise from north", () => {
    expect(bearingDeg({ lat: 47, lng: -121 }, { lat: 47.01, lng: -121 })).toBeCloseTo(0, 1);
    expect(bearingDeg({ lat: 47, lng: -121 }, { lat: 47, lng: -120.99 })).toBeCloseTo(90, 0);
    expect(bearingDeg({ lat: 47, lng: -121 }, { lat: 46.99, lng: -121 })).toBeCloseTo(180, 1);
    expect(bearingDeg({ lat: 47, lng: -121 }, { lat: 47, lng: -121.01 })).toBeCloseTo(270, 0);
  });

  it("rounds to eight compass points", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(44)).toBe("NE");
    expect(compassPoint(200)).toBe("S");
    expect(compassPoint(350)).toBe("N");
    expect(compassPoint(-90)).toBe("W");
  });

  it("uses feet when close and miles further out", () => {
    expect(describeDistance(0.05)).toBe("160 ft");
    expect(describeDistance(1.6)).toBe("1.0 mi");
    expect(describeDistance(40)).toBe("25 mi");
  });

  it("says how precise the fix is", () => {
    expect(describeAccuracy(12)).toBe("GPS within 40 ft");
    expect(describeAccuracy(800)).toBe("GPS rough, within 0.5 mi");
    expect(describeAccuracy(null)).toBeNull();
    expect(describeAccuracy(0)).toBeNull();
  });

  it("tells the user which way the spot is", () => {
    const spot = { lat: 47.01, lng: -121 };
    expect(describeWayToSpot(fix(47, -121), spot)).toBe("Spot is 0.7 mi N of you");
  });

  it("counts a fix within its own accuracy as at the spot", () => {
    const spot = { lat: 47.0002, lng: -121 };
    expect(describeWayToSpot(fix(47, -121, 5), spot)).toBe("You're at the spot");
    expect(describeWayToSpot(fix(47, -121, null), { lat: 47.001, lng: -121 })).toBe(
      "Spot is 360 ft N of you",
    );
  });

  it("draws an accuracy circle only when the phone gives one", () => {
    expect(accuracyCircle(fix(47, -121, null)).features).toHaveLength(0);
    const ring = accuracyCircle(fix(47, -121, 50)).features[0];
    expect(ring.geometry.type).toBe("Polygon");
  });

  it("reads the compass from iPhone and Android orientation events", () => {
    expect(headingFromOrientation({ webkitCompassHeading: 90, alpha: 10, absolute: false })).toBe(90);
    expect(headingFromOrientation({ alpha: 90, absolute: true })).toBe(270);
    expect(headingFromOrientation({ alpha: 90, absolute: false })).toBeNull();
    expect(headingFromOrientation({ alpha: null, absolute: true })).toBeNull();
    // Held sideways (screen turned 90 degrees), the top of the screen points east of the phone's top.
    expect(headingFromOrientation({ webkitCompassHeading: 300 }, 90)).toBe(30);
  });

  it("turns the arrow toward the spot", () => {
    expect(arrowRotation(90, 0)).toBe(90);
    expect(arrowRotation(10, 350)).toBe(20);
    expect(arrowRotation(350, 10)).toBe(340);
  });
});
