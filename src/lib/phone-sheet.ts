import { roundCoordinate } from "@/lib/offline-briefs";
import type { GeodataResult } from "@/types";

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

/** A press that ends this close to where it began, this fast, was meant as a tap. */
const TAP_WOBBLE_PX = 16;
const QUICK_MS = 400;

/** True for a tap by a moving or gloved thumb, which slides a little. */
export function wasTap(deltaY: number, heldMs: number): boolean {
  return Math.abs(deltaY) <= TAP_WOBBLE_PX && heldMs <= QUICK_MS;
}

/** Where the sheet goes when the finger lifts: a tap, a short flick one stop its way, or a drag. */
export function snapAfterRelease(
  current: SheetSnap,
  deltaY: number,
  heldMs: number,
  heights: Record<SheetSnap, number>,
): SheetSnap {
  if (wasTap(deltaY, heldMs)) return snapAfterTap(current);
  if (heldMs <= QUICK_MS && Math.abs(deltaY) <= DRAG_THRESHOLD_PX) {
    return ORDER[ORDER.indexOf(current) + (deltaY < 0 ? 1 : -1)] ?? current;
  }
  return snapAfterDrag(current, deltaY, heights);
}

export interface BriefWatch {
  /** The spot being watched, or null before one is picked. */
  spotKey: string | null;
  /** What was on screen when the spot changed, which is the old spot's brief. */
  before: BriefOnScreen;
  /** True once the sheet has opened for this spot, or the person moved it. */
  settled: boolean;
}

type BriefOnScreen = Partial<Pick<GeodataResult, "coordinates">> | null;

/** Spots this close share one brief, see roundCoordinate. */
function isBriefFor(brief: BriefOnScreen, spotKey: string): boolean {
  if (!brief?.coordinates) return false;
  const [lat, lng] = spotKey.split(",").map(Number);
  return (
    roundCoordinate(brief.coordinates.lat) === roundCoordinate(lat) &&
    roundCoordinate(brief.coordinates.lng) === roundCoordinate(lng)
  );
}

export const NO_BRIEF_WATCH: BriefWatch = { spotKey: null, before: null, settled: true };

/**
 * Decides when the sheet opens by itself: once per spot, when that spot's brief
 * or the reason there isn't one arrives. Never for the empty start screen, and
 * never again after the person moved the sheet for this spot.
 */
export function watchBrief(
  watch: BriefWatch,
  now: { spotKey: string | null; loading: boolean; brief: BriefOnScreen; error: string | null },
): { watch: BriefWatch; open: boolean } {
  if (now.spotKey === null) return { watch: NO_BRIEF_WATCH, open: false };
  if (now.spotKey !== watch.spotKey) {
    // A tap a few feet away keeps the brief already on screen, so nothing new will arrive.
    const settled = isBriefFor(now.brief, now.spotKey);
    return { watch: { spotKey: now.spotKey, before: now.brief, settled }, open: false };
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
