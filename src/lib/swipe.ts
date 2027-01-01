/**
 * Helpers for the forest vs bare-earth swipe on the 2D map.
 * The divider position is a percentage of the map width, from the left edge.
 */

export const SWIPE_MIN = 5;
export const SWIPE_MAX = 95;
export const SWIPE_DEFAULT = 50;
export const SWIPE_KEY_STEP = 5;

export function clampSwipe(percent: number): number {
  if (!Number.isFinite(percent)) return SWIPE_DEFAULT;
  return Math.min(SWIPE_MAX, Math.max(SWIPE_MIN, percent));
}

/**
 * Divider position under a pointer, given the map's bounding box. `open` is the
 * part of the map nothing covers, so the handle can't be dropped under a panel.
 */
export function swipePercentFromPointer(
  clientX: number,
  rect: { left: number; width: number },
  open: { left: number; width: number } = rect,
): number {
  if (rect.width <= 0) return SWIPE_DEFAULT;
  const x = Math.min(open.left + open.width, Math.max(open.left, clientX));
  return clampSwipe(((x - rect.left) / rect.width) * 100);
}

/** Clip for the left-hand (forest) map: show everything left of the divider. */
export function forestClipPath(percent: number): string {
  const right = 100 - clampSwipe(percent);
  return `inset(0 ${right}% 0 0)`;
}

/** Keyboard support for the divider handle. Returns null for keys it ignores. */
export function swipeFromKey(key: string, percent: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clampSwipe(percent - SWIPE_KEY_STEP);
    case "ArrowRight":
    case "ArrowUp":
      return clampSwipe(percent + SWIPE_KEY_STEP);
    case "Home":
      return SWIPE_MIN;
    case "End":
      return SWIPE_MAX;
    default:
      return null;
  }
}
