"use client";

import { useEffect, useRef } from "react";
import { FOCUSABLE, tabTarget } from "@/lib/dialog-focus";

/** Open pop-ups, oldest first. Only the newest one that's on screen hears keys. */
const openDialogs: Array<{ hearsKeys: () => boolean }> = [];

/**
 * Gives a pop-up the keyboard manners people expect: it takes focus when it
 * opens, Tab stays inside, Escape closes it, and focus goes back to where it
 * was. Put the returned ref on the pop-up's frame, with `tabIndex={-1}`.
 *
 * `holds` says whether it covers the rest of the page right now. When it says
 * no, the pop-up takes focus from the button that opened it and gives it back,
 * but leaves the keys alone.
 */
export function useDialogFocus<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
  holds: () => boolean = () => true,
) {
  const dialogRef = useRef<T | null>(null);
  // Read at the key press, so a new function each render doesn't move focus.
  const latest = useRef({ onClose, holds });
  useEffect(() => {
    latest.current = { onClose, holds };
  });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const onScreen = () => dialog.getClientRects().length > 0;
    const cameFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A panel beside the map can also open by itself; don't take someone's typing to it.
    const asked = latest.current.holds() || cameFrom?.tagName === "BUTTON";
    if (asked && onScreen() && !dialog.contains(cameFrom)) dialog.focus({ preventScroll: true });
    const entry = { hearsKeys: () => onScreen() && latest.current.holds() };
    openDialogs.push(entry);

    const handleKeyDown = (event: KeyboardEvent) => {
      if ([...openDialogs].reverse().find((candidate) => candidate.hearsKeys()) !== entry) return;

      if (event.key === "Escape") {
        // A control inside, like an open list, can use up the key first.
        if (event.defaultPrevented) return;
        event.preventDefault();
        // The workspace would close something else with the same press.
        event.stopPropagation();
        latest.current.onClose();
        return;
      }

      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (control) => control.getClientRects().length > 0,
      );
      const active = document.activeElement as HTMLElement | null;
      const next = tabTarget(
        controls.length,
        active ? controls.indexOf(active) : -1,
        event.shiftKey,
        !dialog.contains(active),
      );
      if (next === null) return;
      event.preventDefault();
      controls[next].focus();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      // Someone who has already moved on to another control stays there.
      const active = document.activeElement;
      const lostPlace = !active || active === document.body || dialog.contains(active);
      if (lostPlace && cameFrom?.isConnected) cameFrom.focus({ preventScroll: true });
    };
  }, [open]);

  return dialogRef;
}
