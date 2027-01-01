/** What Tab can reach inside a pop-up. */
export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Where Tab should go to stay inside a pop-up with `count` controls, or null
 * to let the browser move focus itself. `current` is -1 when focus is on the
 * pop-up's own frame, or has slipped outside it.
 */
export function tabTarget(count: number, current: number, backwards: boolean, outside: boolean): number | null {
  if (count === 0) return null;
  const last = count - 1;
  if (outside || current === -1) return backwards ? last : outside ? 0 : null;
  if (backwards) return current === 0 ? last : null;
  return current === last ? 0 : null;
}
