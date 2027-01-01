import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KEYBOARD_SHORTCUTS } from "@/components/Shell/KeyboardShortcuts";
import { LensPicker } from "@/components/Shell/LensPicker";
import { hasWorkToRestore } from "@/lib/autosave";
import { BRIEF_TABS } from "@/lib/brief-tabs";
import { EXPLORER_LENSES, lensNameFor, resolveLensId } from "@/lib/explorer-lenses";
import { getProfileById, PROFILES } from "@/lib/profiles";
import type { GeoSightProject } from "@/lib/project";
import { describeQuickRegions, type CachedQuickRegion } from "@/lib/quick-regions";

describe("the lens picker", () => {
  it("offers the same three as the phone, each with a profile that exists", () => {
    expect(EXPLORER_LENSES.map((lens) => lens.shortLabel)).toEqual(BRIEF_TABS.map((tab) => tab.label));
    for (const lens of EXPLORER_LENSES) {
      expect(getProfileById(lens.profileId).id).toBe(lens.profileId);
      expect(lens.questions.length).toBeGreaterThan(0);
    }
  });

  it("keeps the four older ones, folded away below", () => {
    const picker = (activeLensId: string | null, activeOlderId: string | null) =>
      renderToStaticMarkup(
        createElement(LensPicker, {
          lenses: EXPLORER_LENSES, activeLensId, onSelectLens: () => {}, olderLenses: PROFILES, activeOlderId, onSelectOlder: () => {},
        }),
      );
    const [three, older] = picker("hunt-planner", null).split("<details>");
    expect(three.match(/role="radio"/g)).toHaveLength(3);
    for (const name of ["Field Research", "Hiking / Recreation", "Emergency Response", "Energy &amp; Solar"]) {
      expect(three).not.toContain(name);
      expect(older).toContain(`aria-label="${name}"`);
    }
    expect(older).not.toContain('aria-checked="true"');

    // With one of them on, the closed fold says so and none of the three is marked.
    const on = picker(null, "energy-solar");
    expect(on.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(on).toContain("Older lenses, Energy &amp; Solar is on</summary>");
  });

  it("names what's on by its lens, and old links by their profile", () => {
    expect(lensNameFor("general-explore", "Field Research")).toBe("Discover");
    expect(lensNameFor(null, "Energy & Solar")).toBe("Energy & Solar");
    expect(lensNameFor("hiking", "Hiking / Recreation")).toBe("Hiking / Recreation");
    expect(resolveLensId("road-trip")).toBe("trail-scout");
  });
});

describe("the shortcut list", () => {
  it("gives each key one job", () => {
    const keys = KEYBOARD_SHORTCUTS.map((shortcut) => shortcut.keys);
    expect(new Set(keys).size).toBe(keys.length);
    expect(KEYBOARD_SHORTCUTS.find((shortcut) => shortcut.keys === "M")?.description).toBe("Map style");
    expect(KEYBOARD_SHORTCUTS.find((shortcut) => shortcut.keys === "R")?.description).toMatch(/measure/i);
  });
});

describe("quick regions", () => {
  const region = (directionId: CachedQuickRegion["directionId"], name: string, locality = ""): CachedQuickRegion => ({
    directionId,
    coordinates: { lat: 37.7, lng: -119.6 },
    neighborhoodName: name,
    locality,
    countryName: "United States",
  });

  it("lists a name once and says which way it is", () => {
    const rows = describeQuickRegions([
      region("north", "Mariposa County", "Mariposa County"),
      region("east", "Mariposa County", "Mariposa County"),
      region("south", "Wawona", "Mariposa County"),
    ]);
    expect(rows.map((row) => [row.name, row.detail])).toEqual([
      ["Mariposa County", "North of your spot"],
      ["Wawona", "South of your spot, Mariposa County"],
    ]);
  });
});

describe("the restore offer", () => {
  const shape = { id: "a", type: "marker", coordinates: [], color: "#fff" } as never;
  const project = (patch: Partial<GeoSightProject>) =>
    ({ drawnShapes: [], importedLayers: [], wmsLayers: [], ...patch }) as GeoSightProject;

  it("needs work that isn't on the map already", () => {
    expect(hasWorkToRestore(project({}), [])).toBe(false);
    expect(hasWorkToRestore(project({ drawnShapes: [shape] }), [])).toBe(true);
    expect(hasWorkToRestore(project({ drawnShapes: [shape] }), [shape])).toBe(false);
    expect(hasWorkToRestore(project({ importedLayers: [{} as never] }), [])).toBe(true);
    expect(hasWorkToRestore(project({ wmsLayers: [{} as never] }), [])).toBe(true);
  });
});

describe("the theme before the page draws", () => {
  const themeFor = (stored: string | null, prefersLight: boolean) => {
    const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
    runInNewContext(readFileSync(join(process.cwd(), "public/theme-init.js"), "utf8"), {
      localStorage: { getItem: () => stored },
      window: { matchMedia: () => ({ matches: prefersLight }) },
      document: { documentElement: root },
    });
    return root.dataset.theme;
  };

  it("follows the device once System is stored", () => {
    expect(themeFor("system", false)).toBe("dark");
    expect(themeFor("system", true)).toBe("light");
    expect(themeFor("dark", true)).toBe("dark");
    expect(themeFor(null, false)).toBe("light");
  });

  it("is stored for System, not wiped", () => {
    const provider = readFileSync(join(process.cwd(), "src/components/Theme/ThemeProvider.tsx"), "utf8");
    expect(provider).not.toContain("removeItem");
  });
});
