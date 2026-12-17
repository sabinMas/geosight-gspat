import { defaultBriefTab } from "@/lib/brief-tabs";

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
