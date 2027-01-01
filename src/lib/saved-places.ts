import type { SavedSite } from "@/types";

export const SAVED_SITES_KEY = "geosight.saved-sites";

/** The place itself, without the county, state and country after it. */
export function shortPlaceName(name: string): string {
  const parts = name.split(",").map((part) => part.trim()).filter(Boolean);
  // A house number or one half of a coordinate pair isn't a name by itself.
  return /^-?[\d.]+[a-z]?$/i.test(parts[0] ?? "") ? parts.slice(0, 2).join(", ") : parts[0] ?? "";
}

/** What to call a saved place. Older saves were named "Field Research Site 1". */
export function savedPlaceTitle(site: Pick<SavedSite, "name" | "regionName">): string {
  return shortPlaceName(site.regionName ?? "") || site.name;
}

export function readSavedSites(storage: Pick<Storage, "getItem">): SavedSite[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SAVED_SITES_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as SavedSite[]) : [];
  } catch {
    return [];
  }
}

export interface RemovedItem<T> {
  item: T;
  index: number;
}

/** Take one out, remembering where it was so it can be put back. */
export function takeOut<T>(items: T[], item: T): { rest: T[]; removed: RemovedItem<T> | null } {
  const index = items.indexOf(item);
  if (index === -1) return { rest: items, removed: null };
  return { rest: items.filter((_, i) => i !== index), removed: { item, index } };
}

export function putBack<T>(items: T[], removed: RemovedItem<T>): T[] {
  return [...items.slice(0, removed.index), removed.item, ...items.slice(removed.index)];
}

/**
 * Why Compare can't open yet, or null when it can. Places saved with different
 * lenses are scored on different things, so they don't go side by side.
 */
export function compareNotice(withThisLens: number, inAll: number): string | null {
  if (withThisLens >= 2) return null;
  if (inAll >= 2) return "Compare works on places saved with the same lens.";
  return inAll === 0
    ? "Save this place first, then search for a second one to compare."
    : "Search for one more place and save it to compare the two.";
}
