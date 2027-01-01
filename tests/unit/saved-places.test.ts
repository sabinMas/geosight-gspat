import { putBack, readSavedSites, savedPlaceTitle, shortPlaceName, takeOut } from "@/lib/saved-places";

describe("saved places", () => {
  it("leads with the real place name, also for older saves", () => {
    expect(
      savedPlaceTitle({ name: "Field Research Site 1", regionName: "Harts Pass, Okanogan County, Washington" }),
    ).toBe("Harts Pass");
    expect(savedPlaceTitle({ name: "Field Research Site 2", regionName: "" })).toBe("Field Research Site 2");
  });

  it("keeps both halves of an address or coordinates", () => {
    expect(shortPlaceName("123, Main Street, Kent")).toBe("123, Main Street");
    expect(shortPlaceName("46.8523, -121.7603")).toBe("46.8523, -121.7603");
  });

  it("puts a removed place back where it was", () => {
    const places = ["a", "b", "c"];
    const { rest, removed } = takeOut(places, "b");
    expect(rest).toEqual(["a", "c"]);
    expect(putBack(rest, removed!)).toEqual(places);
    expect(takeOut(places, "x")).toEqual({ rest: places, removed: null });
  });

  it("reads nothing from damaged storage instead of failing", () => {
    expect(readSavedSites({ getItem: () => "{broken" })).toEqual([]);
    expect(readSavedSites({ getItem: () => '{"a":1}' })).toEqual([]);
    expect(readSavedSites({ getItem: () => null })).toEqual([]);
  });
});
