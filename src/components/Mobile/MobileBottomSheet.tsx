"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { snapAfterRelease, snapAfterTap, wasTap, type SheetSnap } from "@/lib/phone-sheet";
import { cn } from "@/lib/utils";

interface MobileBottomSheetProps {
  snap: SheetSnap;
  onSnapChange: (snap: SheetSnap) => void;
  /** Always visible; tapping or dragging it moves the sheet. */
  peekContent: React.ReactNode;
  children: React.ReactNode;
}

// The closed height is shared with the map buttons that sit above the sheet
// (--phone-sheet-peek in globals.css). dvh, so the handle can't slip under the
// browser's own bars, and full height always stops below the search bar.
const SNAP_HEIGHTS: Record<SheetSnap, string> = {
  peek: "var(--phone-sheet-peek)",
  half: "48dvh",
  full: "min(88dvh, calc(100dvh - env(safe-area-inset-top, 0px) - 4rem))",
};

const HANDLE_LABELS: Record<SheetSnap, string> = {
  peek: "Open the brief",
  half: "Show the whole brief",
  full: "Close the brief",
};

/** The sheet follows the finger once it has moved this far. */
const TAP_SLOP_PX = 6;

export function MobileBottomSheet({ snap, onSnapChange, peekContent, children }: MobileBottomSheetProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const dragStartY = useRef<number | null>(null);
  /** When the press began, and on what. */
  const pressRef = useRef<{ at: number; target: Element | null }>({ at: 0, target: null });
  const draggedRef = useRef(false);
  const [dragDelta, setDragDelta] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragStartY.current = e.clientY;
    pressRef.current = { at: e.timeStamp, target: e.target as Element };
    draggedRef.current = false;
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    // Let go outside the row before it became a drag.
    if (e.buttons === 0) {
      dragStartY.current = null;
      return;
    }
    const delta = e.clientY - dragStartY.current;
    if (!draggedRef.current) {
      if (Math.abs(delta) < TAP_SLOP_PX) return;
      // Only now, so a tap on a button in the row still reaches that button.
      draggedRef.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setIsDragging(true);
    }
    setDragDelta(delta);
  }, []);

  const endDrag = useCallback(
    (e: React.PointerEvent) => {
      if (dragStartY.current === null) return;
      const delta = e.clientY - dragStartY.current;
      dragStartY.current = null;
      setDragDelta(0);
      setIsDragging(false);
      if (!draggedRef.current) return;
      // Some browsers send a click after a drag and some don't.
      window.setTimeout(() => {
        draggedRef.current = false;
      }, 50);
      if (e.type === "pointercancel") return;
      const heldMs = e.timeStamp - pressRef.current.at;
      // A tap that slid a little on a button in the row still presses that button.
      const button = pressRef.current.target?.closest("button");
      if (button && button !== handleRef.current && wasTap(delta, heldMs)) {
        button.click();
        return;
      }
      const height = window.innerHeight;
      onSnapChange(snapAfterRelease(snap, delta, heldMs, { peek: 116, half: height * 0.48, full: height * 0.88 }));
    },
    [onSnapChange, snap],
  );

  // Taps and the keyboard both arrive here as clicks; the click that ends a
  // drag doesn't count.
  const handleClick = useCallback(() => {
    if (draggedRef.current) return;
    onSnapChange(snapAfterTap(snap));
  }, [onSnapChange, snap]);

  // Reset scroll to top when snap changes away from full
  useEffect(() => {
    if (snap !== "full" && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [snap]);

  const baseHeight = SNAP_HEIGHTS[snap];
  const closed = snap === "peek";

  return (
    <div
      className={cn(
        "pointer-events-auto fixed bottom-0 left-0 right-0 z-[32] flex min-h-[var(--phone-sheet-peek)] flex-col rounded-t-[1.75rem] border-t border-[color:var(--border-soft)] bg-[var(--background-elevated)] shadow-[var(--shadow-panel)]",
        !isDragging && "transition-[height] duration-300 ease-out motion-reduce:transition-none",
      )}
      style={{ height: isDragging ? `calc(${baseHeight} - ${dragDelta}px)` : baseHeight }}
      role="region"
      aria-label="Brief for this spot"
    >
      <div
        className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={handleClick}
      >
        <button
          ref={handleRef}
          type="button"
          aria-expanded={!closed}
          aria-controls="phone-brief"
          aria-label={HANDLE_LABELS[snap]}
          className="flex h-11 w-full cursor-grab items-center justify-center rounded-t-[1.75rem] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--foreground)] active:cursor-grabbing"
        >
          <span aria-hidden="true" className="h-1.5 w-10 rounded-full bg-[var(--border-control)]" />
        </button>
        <div className="px-4 pb-3">{peekContent}</div>
      </div>

      {/* Out of reach for taps, Tab and screen readers while the sheet is down. */}
      <div
        id="phone-brief"
        ref={scrollRef}
        inert={closed}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]",
          closed && !isDragging && "opacity-0",
        )}
      >
        {children}
      </div>
    </div>
  );
}
