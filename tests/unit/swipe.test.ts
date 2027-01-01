import {
  SWIPE_DEFAULT,
  SWIPE_MAX,
  SWIPE_MIN,
  clampSwipe,
  forestClipPath,
  swipeFromKey,
  swipePercentFromPointer,
} from "@/lib/swipe";

describe("forest vs bare-earth swipe", () => {
  it("keeps the divider inside the map", () => {
    expect(clampSwipe(-20)).toBe(SWIPE_MIN);
    expect(clampSwipe(140)).toBe(SWIPE_MAX);
    expect(clampSwipe(Number.NaN)).toBe(SWIPE_DEFAULT);
    expect(clampSwipe(37)).toBe(37);
  });

  it("follows the pointer", () => {
    expect(swipePercentFromPointer(150, { left: 100, width: 200 })).toBe(25);
    expect(swipePercentFromPointer(0, { left: 100, width: 200 })).toBe(SWIPE_MIN);
    expect(swipePercentFromPointer(50, { left: 0, width: 0 })).toBe(SWIPE_DEFAULT);
  });

  it("stops at the edge of a side panel, where the handle can still be reached", () => {
    const map = { left: 0, width: 1440 };
    const open = { left: 336, width: 708 };
    expect(swipePercentFromPointer(1300, map, open)).toBe(72.5);
    expect(swipePercentFromPointer(40, map, open)).toBeCloseTo(23.33, 1);
    expect(swipePercentFromPointer(720, map, open)).toBe(50);
  });

  it("clips the forest map to the left of the divider", () => {
    expect(forestClipPath(30)).toBe("inset(0 70% 0 0)");
  });

  it("moves with arrow keys and jumps with Home and End", () => {
    expect(swipeFromKey("ArrowLeft", 50)).toBe(45);
    expect(swipeFromKey("ArrowRight", 93)).toBe(SWIPE_MAX);
    expect(swipeFromKey("Home", 50)).toBe(SWIPE_MIN);
    expect(swipeFromKey("End", 50)).toBe(SWIPE_MAX);
    expect(swipeFromKey("a", 50)).toBeNull();
  });
});
