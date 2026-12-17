import { defaultBriefTab } from "@/lib/brief-tabs";
import { getExplorerLensById, resolveLensId } from "@/lib/explorer-lenses";

describe("defaultBriefTab", () => {
  it("opens the tab that matches the lens", () => {
    expect(defaultBriefTab("hunt-planner")).toBe("hunt");
    expect(defaultBriefTab("land-quick-check")).toBe("hunt");
    expect(defaultBriefTab("trail-scout")).toBe("trail");
    expect(defaultBriefTab("road-trip")).toBe("trail");
    expect(defaultBriefTab("general-explore")).toBe("discover");
    expect(defaultBriefTab(null)).toBe("discover");
  });
});

describe("legacy lens links", () => {
  it("sends v1 lenses to the v2 lens they were merged into", () => {
    expect(resolveLensId("road-trip")).toBe("trail-scout");
    expect(resolveLensId("land-quick-check")).toBe("hunt-planner");
    expect(resolveLensId("field-research")).toBe("general-explore");
    expect(resolveLensId("trail-scout")).toBe("trail-scout");
    expect(resolveLensId(null)).toBeUndefined();
    expect(getExplorerLensById("road-trip")?.label).toBe("Trail Scout");
  });
});
