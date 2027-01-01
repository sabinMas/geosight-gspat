import { runHook } from "./hook-harness";
import { useSavedSites } from "@/hooks/useSavedSites";
import { compareNotice, putBack, readSavedSites, savedPlaceTitle, shortPlaceName, takeOut } from "@/lib/saved-places";
import type { SavedSite } from "@/types";

jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());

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

  it("counts every saved place, whichever lens it was saved with", async () => {
    const site = (id: string, profileId: string) => ({ id, profileId, score: { total: 50 } }) as SavedSite;
    const stored = JSON.stringify([site("a", "field-research"), site("b", "hiking")]);
    Object.assign(globalThis, { window: { localStorage: { getItem: () => stored, setItem: () => undefined } } });
    const view = runHook(useSavedSites, "field-research");
    await view.flush();
    Reflect.deleteProperty(globalThis, "window");
    expect(view.result.allSites.map((saved) => saved.id)).toEqual(["a", "b"]);
    expect(view.result.sites.map((saved) => saved.id)).toEqual(["a"]);
  });

  it("says why two places can't be compared yet", () => {
    expect(compareNotice(2, 3)).toBeNull();
    expect(compareNotice(1, 2)).toBe("Compare works on places saved with the same lens.");
    expect(compareNotice(0, 2)).toBe("Compare works on places saved with the same lens.");
    expect(compareNotice(1, 1)).toMatch(/^Search for one more place/);
    expect(compareNotice(0, 1)).toMatch(/^Search for one more place/);
    expect(compareNotice(0, 0)).toMatch(/^Save this place first/);
  });
});
