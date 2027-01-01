import { normalizeProfileId, toPublicLensId } from "@/lib/lenses";
import type { WorkspaceCardId } from "@/types";

export interface ExplorerLens {
  id: string;
  label: string;
  /** What the phone tabs and the lens picker call it. */
  shortLabel: string;
  icon: string;
  tagline: string;
  profileId: string;
  defaultCards: WorkspaceCardId[];
  summaryQuestion: string;
  whyItMatters: string;
  factors?: string[];
  /** Questions the chat offers. */
  questions: string[];
}

const LENS_DEFINITIONS: ExplorerLens[] = [
  {
    id: "hunt-planner",
    label: "Hunt Planner",
    shortLabel: "Hunt",
    icon: "Target",
    tagline: "Scout terrain, access, and water before you go.",
    profileId: "hiking",
    defaultCards: [
      "active-location",
      "chat",
      "results",
      "factor-breakdown",
      "terrain-viewer",
      "hazard-context",
      "elevation-profile",
      "flood-risk",
      "outdoor-fit",
    ],
    summaryQuestion:
      "Is this area good for hunting? Summarize terrain, access, water proximity, and hazards in plain English.",
    whyItMatters:
      "Reviews terrain ruggedness, trail and road access, water feature proximity, wildfire risk, and seasonal weather patterns.",
    factors: ["Terrain", "Wildlife", "Access", "Water", "Season"],
    questions: [
      "How steep and rough is the ground here?",
      "How far is the nearest road or trail?",
      "Where is the nearest water?",
      "Any weather alerts or fires to know about today?",
    ],
  },
  {
    id: "trail-scout",
    label: "Trail Scout",
    shortLabel: "Trail",
    icon: "Trees",
    tagline: "Find out if a hike is worth it before you boot up.",
    profileId: "hiking",
    defaultCards: [
      "active-location",
      "chat",
      "results",
      "route-planner",
      "factor-breakdown",
      "terrain-viewer",
      "elevation-profile",
      "air-quality",
      "outdoor-fit",
      "trip-summary",
    ],
    summaryQuestion:
      "Is this a good hike? Tell me about the terrain, elevation, and air quality in plain English.",
    whyItMatters:
      "Checks trail access, elevation gain, air quality, wildfire exposure, and outdoor fit score for the area.",
    factors: ["Elevation", "Surface", "Water", "Shade", "Distance"],
    questions: [
      "How hard is the ground here to walk?",
      "Are there trails or trailheads close by?",
      "Is there water near here?",
      "Is today's weather good for a hike?",
    ],
  },
  {
    id: "general-explore",
    label: "Discover",
    shortLabel: "Discover",
    icon: "Compass",
    tagline: "Drop a pin anywhere and see what's on the ground.",
    profileId: "field-research",
    defaultCards: [
      "active-location",
      "chat",
      "results",
      "factor-breakdown",
      "terrain-viewer",
      "hazard-context",
      "elevation-profile",
      "air-quality",
      "flood-risk",
    ],
    summaryQuestion:
      "What's interesting or notable about this place? Give me a plain-English overview.",
    whyItMatters:
      "Checks terrain character, hazard context, flood risk, air quality, and elevation to surface what stands out.",
    factors: ["LiDAR terrain", "Slope", "Hazards", "Weather", "Fires"],
    questions: [
      "What stands out about this place?",
      "How steep is it here?",
      "What roads, trails and water are close by?",
      "Any weather alerts or fires to know about today?",
    ],
  },
];

/**
 * The three v2 lenses, in the order people see them: Discover, Trail, Hunt.
 * Older lenses stay resolvable by id so saved links keep working, but they
 * are no longer offered.
 */
const VISIBLE_LENS_IDS = ["general-explore", "trail-scout", "hunt-planner"] as const;

export const EXPLORER_LENSES: ExplorerLens[] = VISIBLE_LENS_IDS.map((id) => {
  const lens = LENS_DEFINITIONS.find((candidate) => candidate.id === id);
  if (!lens) {
    throw new Error(`Missing lens definition: ${id}`);
  }
  return lens;
});

/**
 * v1 lenses folded into the three v2 lenses. Old links and saved projects that
 * name one of these open the lens it was merged into.
 */
const LEGACY_LENS_ALIASES: Record<string, (typeof VISIBLE_LENS_IDS)[number]> = {
  "road-trip": "trail-scout",
  "land-quick-check": "hunt-planner",
  "field-research": "general-explore",
  "emergency-response": "general-explore",
  "energy-solar": "general-explore",
  agriculture: "general-explore",
};

export function resolveLensId(id: string | null | undefined): string | undefined {
  if (!id) {
    return undefined;
  }
  return LEGACY_LENS_ALIASES[id] ?? id;
}

export function getExplorerLensById(id: string): ExplorerLens | undefined {
  const resolved = resolveLensId(id) ?? id;
  return EXPLORER_LENSES.find((lens) => lens.id === resolved);
}

/** The name to show: the lens's when one is on, else the older profile's. */
export function lensNameFor(lensId: string | null | undefined, profileName: string): string {
  return (lensId && getExplorerLensById(lensId)?.label) || profileName;
}

/** In a link, says the older lens in `profile` was picked on purpose. */
export const OLDER_LENS_PARAM = "older";

/**
 * What a link or a saved project opens with. A lens decides its own profile.
 * With no lens, the two profiles that Discover and Trail run on open as those,
 * unless somebody picked the older one on purpose.
 */
export function openingLens({
  lens,
  profile,
  keepProfile = false,
}: {
  lens?: string | null;
  profile?: string | null;
  keepProfile?: boolean;
}): { lensId?: string; profileId?: string } {
  const named = lens ? getExplorerLensById(lens) : undefined;
  if (named) return { lensId: named.id, profileId: named.profileId };
  // Older links also wrote the hiking profile as a lens.
  const profileId: string | undefined = normalizeProfileId(profile ?? toPublicLensId(lens));
  if (keepProfile) return { profileId };
  if (!profileId || profileId === "field-research") return openingLens({ lens: "general-explore" });
  if (profileId === "hiking") return openingLens({ lens: "trail-scout" });
  return { profileId };
}

/** The page's link with this lens, or this older profile, in place of the one it had. */
export function withLensInLink(search: string, chosen: { lensId: string } | { olderProfileId: string }): string {
  const params = new URLSearchParams(search);
  for (const name of ["lens", "profile", OLDER_LENS_PARAM]) params.delete(name);
  if ("lensId" in chosen) {
    params.set("lens", chosen.lensId);
  } else {
    params.set("profile", chosen.olderProfileId);
    params.set(OLDER_LENS_PARAM, "1");
  }
  return `?${params.toString()}`;
}
