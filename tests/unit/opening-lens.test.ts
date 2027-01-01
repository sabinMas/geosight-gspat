import { runHook } from "./hook-harness";
import ExplorePage from "@/app/explore/page";
import { useExploreState } from "@/hooks/useExploreState";
import { lensNameFor, openingLens, withLensInLink } from "@/lib/explorer-lenses";
import { getProfileById } from "@/lib/profiles";
import { deserializeProject, serializeProject, type GeoSightProject } from "@/lib/project";
import type { DrawnShape, ExploreInitState } from "@/types";

const mockReplace = jest.fn();
/** What Next hands the page: the link it opened with, until Next itself changes it. */
const mockOpenedWith = new URLSearchParams("lat=47&lng=-121&lens=general-explore&view=2d");
jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());
jest.mock("next/navigation", () => {
  const router = { replace: (href: string) => mockReplace(href) };
  return {
    useRouter: () => router,
    usePathname: () => "/explore",
    useSearchParams: () => mockOpenedWith,
  };
});
jest.mock("@turf/turf", () => ({ bbox: () => [0, 0, 0, 0] }));
jest.mock("@/hooks/useQuickRegions", () => ({ useQuickRegions: () => ({ quickRegions: [], quickRegionsLoading: false }) }));
jest.mock("@/components/Explore/ExploreWorkspace", () => ({ ExploreWorkspace: () => null }));
jest.mock("@/components/Explore/ExploreProvider", () => ({ ExploreProvider: () => null }));

async function opensWith(query: string): Promise<ExploreInitState> {
  const searchParams = Promise.resolve(Object.fromEntries(new URLSearchParams(query)));
  const page = await ExplorePage({ searchParams });
  return (page.props as { initialState: ExploreInitState }).initialState;
}

/** The name people see and the profile the score runs on. */
async function shown(query: string) {
  const { lensId, profileId } = await opensWith(query);
  const profile = getProfileById(profileId ?? "field-research");
  return [lensNameFor(lensId, profile.name), profile.id];
}

describe("what a link opens with", () => {
  it.each([
    ["", "Discover", "field-research"],
    ["lat=47&lng=-121&profile=field-research", "Discover", "field-research"],
    ["lat=47&lng=-121&profile=hiking", "Trail Scout", "hiking"],
    ["profile=residential", "Trail Scout", "hiking"],
    ["lens=hiking", "Trail Scout", "hiking"],
    ["lens=hunt-planner", "Hunt Planner", "hiking"],
    // Old links carried both. The name and the score have to agree.
    ["profile=energy-solar&lens=energy-solar", "Discover", "field-research"],
    ["profile=hiking&lens=general-explore", "Discover", "field-research"],
    // Older lenses, from before and after they were folded away.
    ["profile=energy-solar", "Energy & Solar", "energy-solar"],
    ["profile=emergency-response&older=1", "Emergency Response", "emergency-response"],
  ])("%s opens as %s", async (query, name, profileId) => {
    expect(await shown(query)).toEqual([name, profileId]);
  });

  it.each(["field-research", "hiking", "emergency-response", "energy-solar"])(
    "keeps %s when it was picked under Older lenses",
    async (id) => {
      const link = withLensInLink("?lens=hunt-planner&lat=47", { olderProfileId: id });
      expect(link).not.toContain("lens=");
      expect(await shown(link)).toEqual([getProfileById(id).name, id]);
      // Picking one of the three again leaves nothing of it behind.
      expect(withLensInLink(link, { lensId: "trail-scout" })).toBe("?lat=47&lens=trail-scout");
    },
  );

  it("leaves the older full view as it was", async () => {
    expect(await opensWith("mode=pro&profile=hiking")).toMatchObject({ lensId: undefined, profileId: "hiking" });
  });
});

describe("what a saved project opens with", () => {
  const saved = (activeLensId: string | null, activeProfileId: string) =>
    serializeProject({
      selectedPoint: { lat: 47, lng: -121 }, selectedLocationName: "Spot", activeProfileId, activeLensId,
      appMode: "explorer", drawnShapes: [], openCardIds: [], wmsLayers: [], importedLayers: [],
      layers: { water: true, power: false, roads: true, heatmap: false, buildings: false },
      globeViewMode: "satellite",
    });
  const opened = (project: GeoSightProject) => {
    const { activeLensId, activeProfileId } = deserializeProject(project);
    return [activeLensId, activeProfileId];
  };

  it("brings back the lens or the older one that was on", () => {
    expect(opened(saved("hunt-planner", "hiking"))).toEqual(["hunt-planner", "hiking"]);
    expect(opened(saved(null, "field-research"))).toEqual([null, "field-research"]);
    expect(opened(saved(null, "energy-solar"))).toEqual([null, "energy-solar"]);
  });

  it("reads files from before, where the profile stood in for the lens", () => {
    const before = (profile: string, lensId = profile) => ({ ...saved(null, profile), lensId });
    expect(opened(before("field-research"))).toEqual(["general-explore", "field-research"]);
    expect(opened(before("hiking"))).toEqual(["trail-scout", "hiking"]);
    expect(opened(before("energy-solar"))).toEqual([null, "energy-solar"]);
    expect(opened(before("energy-solar", "general-explore"))).toEqual(["general-explore", "field-research"]);
  });
});

describe("the page's link after a lens was picked", () => {
  const location = { search: "" };
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["nextTick"] });
    mockReplace.mockReset();
    // Picking a lens rewrites the address bar without telling Next.
    location.search = "?lat=47&lng=-121&lens=hunt-planner&view=2d";
    Object.assign(globalThis, { window: { location, setTimeout, clearTimeout } });
  });
  afterEach(() => {
    jest.useRealTimers();
    Reflect.deleteProperty(globalThis, "window");
  });
  const lensIn = (call: number) => new URLSearchParams(mockReplace.mock.calls[call][0].split("?")[1]).get("lens");

  it("stays on the new lens when something is drawn or the view changes", async () => {
    const init = { lat: 47, lng: -121, lensId: "general-explore", mapView: "2d" } as ExploreInitState;
    const view = runHook(useExploreState, init);
    await view.flush();
    view.result.addDrawnShape({ id: "a", type: "marker", coordinates: [{ lat: 47, lng: -121 }], color: "#fff" } as DrawnShape);
    await view.flush();
    jest.advanceTimersByTime(1_000);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace.mock.calls[0][0]).toContain("shapes=");
    expect(lensIn(0)).toBe("hunt-planner");

    view.result.setAppMode("pro");
    expect(lensIn(1)).toBe("hunt-planner");
  });
});

it("never falls back to no lens at all", () => {
  for (const profile of [undefined, null, "", "field-research", "hiking"]) {
    expect(openingLens({ profile }).lensId).toBeDefined();
  }
});
