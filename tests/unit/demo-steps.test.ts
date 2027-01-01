import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DEMO_SCENARIOS, demoStepsFor } from "@/lib/demo-scenarios";
import { LANDING_WALKTHROUGH_STEPS, WALKTHROUGH_STEPS } from "@/lib/demos/walkthrough";
import { explorePageTitle } from "@/lib/page-title";

function componentSource(dir: string): string {
  return readdirSync(dir)
    .map((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return componentSource(path);
      return path.endsWith(".tsx") ? readFileSync(path, "utf8") : "";
    })
    .join("\n");
}

const source = componentSource(join(__dirname, "../../src/components"));

describe("demo steps", () => {
  it("only point at things that are on the page", () => {
    for (const step of DEMO_SCENARIOS.flatMap((scenario) => scenario.steps)) {
      if (step.targetId) expect(source).toContain(`data-demo-id="${step.targetId}"`);
    }
    for (const step of [...WALKTHROUGH_STEPS, ...LANDING_WALKTHROUGH_STEPS]) {
      expect(
        source.includes(`data-walkthrough="${step.target}"`) || source.includes(`id="${step.target}"`),
      ).toBe(true);
    }
  });

  it("leave side panel cards out on a phone, and keep enough steps for a tour", () => {
    for (const scenario of DEMO_SCENARIOS) {
      const phone = demoStepsFor(scenario, true);
      expect(phone.length).toBeGreaterThanOrEqual(3);
      expect(phone.filter((step) => step.cardId || step.targetId === "demo-panel")).toEqual([]);
      expect(demoStepsFor(scenario, false).some((step) => step.only === "phone")).toBe(false);
    }
  });

  it("don't ask for the elevation line tool or the parks list, which don't exist here", () => {
    const words = DEMO_SCENARIOS.flatMap((s) => s.steps.map((step) => step.message)).join(" ");
    expect(words).not.toMatch(/draw a line|NPS API/i);
  });
});

describe("explorePageTitle", () => {
  it("names the place, in a length a tab can show", () => {
    expect(explorePageTitle({ location: "Mount Rainier, Pierce County, Washington, United States" })).toBe(
      "Mount Rainier | GeoSight",
    );
    expect(explorePageTitle({ location: "123, Main Street, Kent, Washington" })).toBe("123, Main Street | GeoSight");
  });

  it("falls back to coordinates, then to the map", () => {
    expect(explorePageTitle({ lat: "48.720712", lng: "-120.670611" })).toBe("48.7207, -120.6706 | GeoSight");
    expect(explorePageTitle({ location: "46.8523, -121.7603" })).toBe("46.8523, -121.7603 | GeoSight");
    expect(explorePageTitle({ lat: "abc", lng: "1" })).toBe("Map | GeoSight");
    expect(explorePageTitle({})).toBe("Map | GeoSight");
  });
});
