import { describeFollowing, locateAction } from "@/lib/phone-locate";

const saddle = { lat: 48.7207, lng: -120.6706 };
const fixAt = (lat: number, lng: number, accuracyM: number | null = 8) => ({
  lat,
  lng,
  accuracyM,
  headingDeg: null,
  at: 0,
});

describe("the phone's locate button", () => {
  it("briefs where you stand when no spot is open", () => {
    expect(locateAction(fixAt(48.7, -120.6), null)).toBe("brief");
  });

  it("never swaps out a scouted spot by itself", () => {
    expect(locateAction(fixAt(48.7, -120.6), saddle)).toBe("offer");
    expect(locateAction(fixAt(47.38, -122.23), saddle)).toBe("offer");
  });

  it("only follows when you're standing at the spot", () => {
    expect(locateAction(fixAt(saddle.lat + 0.0001, saddle.lng), saddle)).toBe("follow");
  });

  it("says the brief stays open, and why it can't brief here without signal", () => {
    expect(describeFollowing({ canBriefHere: true, onGlobe: false })).toMatch(/stays open/);
    expect(describeFollowing({ canBriefHere: false, onGlobe: false })).toMatch(/no signal.*stays open/i);
    expect(describeFollowing({ canBriefHere: true, onGlobe: true })).toMatch(/2D map/);
  });
});
