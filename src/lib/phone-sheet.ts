/** How far the phone's brief sheet is open. */
export type SheetSnap = "peek" | "half" | "full";

const ORDER: SheetSnap[] = ["peek", "half", "full"];

/** A drag shorter than this leaves the sheet where it was. */
const DRAG_THRESHOLD_PX = 48;

/**
 * Where the sheet settles after a drag: the nearest stop in the direction of
 * the drag, so one long pull can go all the way up or down.
 */
export function snapAfterDrag(
  current: SheetSnap,
  deltaY: number,
  heights: Record<SheetSnap, number>,
): SheetSnap {
  if (Math.abs(deltaY) <= DRAG_THRESHOLD_PX) return current;
  const from = ORDER.indexOf(current);
  const reachable = deltaY < 0 ? ORDER.slice(from + 1) : ORDER.slice(0, from);
  const released = heights[current] - deltaY;
  return reachable.reduce(
    (best, snap) =>
      Math.abs(heights[snap] - released) < Math.abs(heights[best] - released) ? snap : best,
    reachable[0] ?? current,
  );
}

/** What a tap or the keyboard does: open, open all the way, close. */
export function snapAfterTap(current: SheetSnap): SheetSnap {
  return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
}

export interface BriefWatch {
  /** The spot being watched, or null before one is picked. */
  spotKey: string | null;
  /** What was on screen when the spot changed, which is the old spot's brief. */
  before: unknown;
  /** True once the sheet has opened for this spot, or the person moved it. */
  settled: boolean;
}

export const NO_BRIEF_WATCH: BriefWatch = { spotKey: null, before: null, settled: true };

/**
 * Decides when the sheet opens by itself: once per spot, when that spot's brief
 * or the reason there isn't one arrives. Never for the empty start screen, and
 * never again after the person moved the sheet for this spot.
 */
export function watchBrief(
  watch: BriefWatch,
  now: { spotKey: string | null; loading: boolean; brief: unknown; error: string | null },
): { watch: BriefWatch; open: boolean } {
  if (now.spotKey === null) return { watch: NO_BRIEF_WATCH, open: false };
  if (now.spotKey !== watch.spotKey) {
    return { watch: { spotKey: now.spotKey, before: now.brief, settled: false }, open: false };
  }
  if (watch.settled || now.loading) return { watch, open: false };
  const arrived = now.brief ? now.brief !== watch.before : Boolean(now.error);
  return arrived ? { watch: { ...watch, settled: true }, open: true } : { watch, open: false };
}

/**
 * How far above the middle of the map to put a picked spot on a phone, so it
 * stays in view between the search bar and the half-open sheet.
 */
export function phoneSpotLift(mapHeight: number): number {
  const searchBarBottom = 60;
  const sheetTop = mapHeight * 0.52;
  return Math.max(0, Math.round(mapHeight / 2 - (searchBarBottom + sheetTop) / 2));
}

/** Room to leave around things the phone's map has to show above the half-open sheet. */
export function phoneMapPadding(mapHeight: number) {
  return { top: Math.round(mapHeight * 0.12), bottom: Math.round(mapHeight * 0.52), left: 48, right: 48 };
}
