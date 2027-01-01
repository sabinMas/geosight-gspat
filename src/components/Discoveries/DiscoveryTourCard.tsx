"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  DISCOVERY_PARAM,
  LIDAR_DISCOVERIES,
  discoveryById,
  stepDiscovery,
  type LidarDiscovery,
} from "@/lib/lidar-discoveries";
import { cn } from "@/lib/utils";

const SMALL_CARD_BUTTON =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--foreground)] hover:bg-[var(--surface-soft)]";

interface DiscoveryTourCardProps {
  /** Move the explorer to a place: select the spot and load its brief. */
  onGo: (discovery: LidarDiscovery) => void;
  /** Called when the card shows or closes. */
  onShownChange?: (shown: boolean) => void;
}

function setDiscoveryParam(id: string | null) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (id) params.set(DISCOVERY_PARAM, id);
  else params.delete(DISCOVERY_PARAM);
  const query = params.toString();
  window.history.replaceState(window.history.state, "", query ? `?${query}` : window.location.pathname);
}

/**
 * When the explorer opens from the LiDAR discoveries gallery, this card names
 * the place, says what to look for and steps to the next or previous place
 * without going back to the gallery.
 */
export function DiscoveryTourCard({ onGo, onShownChange }: DiscoveryTourCardProps) {
  const searchParams = useSearchParams();
  // Read the starting place once, on the first render, so the phone's sheet knows
  // to stay down before a fast brief can open it. After that the card owns which
  // place is shown.
  const [current, setCurrent] = useState<LidarDiscovery | null>(() =>
    discoveryById(searchParams.get(DISCOVERY_PARAM)),
  );
  /** On a phone or a short window, "Look for" waits behind a tap so the card stays small. */
  const [lookForOpen, setLookForOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const shown = current !== null;
  useEffect(() => {
    onShownChange?.(shown);
    // Lift the phone's map buttons so they sit above the card, not under it.
    const root = document.documentElement;
    if (shown) root.style.setProperty("--phone-tour-card", "4.75rem");
    return () => {
      root.style.removeProperty("--phone-tour-card");
    };
  }, [shown, onShownChange]);

  // On a computer the card's height depends on the text, so measure it and
  // lift the map buttons that much.
  useEffect(() => {
    const card = cardRef.current;
    if (!shown || !card || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--map-tour-card", `${Math.round(card.offsetHeight) + 12}px`);
    });
    observer.observe(card);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--map-tour-card");
    };
  }, [shown]);

  if (!current) return null;

  const index = LIDAR_DISCOVERIES.findIndex((discovery) => discovery.id === current.id);
  const go = (step: 1 | -1) => {
    const next = stepDiscovery(current.id, step);
    setDiscoveryParam(next.id);
    setCurrent(next);
    onGo(next);
  };
  const close = () => {
    setDiscoveryParam(null);
    setCurrent(null);
  };

  return (
    <div
      ref={cardRef}
      // On a phone it sits just above the brief sheet, and the sheet slides over it.
      // On a computer it sits above the location card, between the side panels.
      className="pointer-events-auto fixed bottom-[calc(var(--phone-sheet-peek)+0.5rem)] left-1/2 z-[31] w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--background-elevated)] p-2 text-sm text-[var(--foreground)] shadow-xl backdrop-blur lg:bottom-20 lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:z-40 lg:mx-auto lg:w-auto lg:max-w-2xl lg:translate-x-0 tall-desk:p-4 xl:bottom-24"
      role="region"
      aria-label="LiDAR discovery tour"
    >
      <div className="flex items-center gap-1 tall-desk:hidden">
        <button
          type="button"
          onClick={() => setLookForOpen((open) => !open)}
          aria-expanded={lookForOpen}
          aria-controls="discovery-look-for"
          className="min-h-11 min-w-0 flex-1 rounded-xl px-2 text-left"
        >
          <span className="block truncate font-semibold">{current.name}</span>
          <span className="block truncate text-xs text-[var(--muted-foreground)]">
            {lookForOpen ? "Hide what to look for" : "Show what to look for"}
          </span>
        </button>
        <button type="button" onClick={() => go(-1)} aria-label="Previous discovery" className={SMALL_CARD_BUTTON}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => go(1)} aria-label="Next discovery" className={SMALL_CARD_BUTTON}>
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
        <button type="button" onClick={close} aria-label="Close the discovery tour" className={SMALL_CARD_BUTTON}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="hidden items-start justify-between gap-3 tall-desk:flex">
        <div className="min-w-0">
          <div className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
            LiDAR discovery {index + 1} of {LIDAR_DISCOVERIES.length}
          </div>
          <div className="mt-0.5 text-base font-semibold">{current.name}</div>
          <div className="text-xs text-[var(--muted-foreground)]">{current.place}</div>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Close the discovery tour"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--border-soft)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p
        id="discovery-look-for"
        className={cn(
          "px-2 pb-1 leading-6 text-[var(--muted-foreground)] tall-desk:mt-2 tall-desk:block tall-desk:p-0",
          !lookForOpen && "hidden",
        )}
      >
        <span className="font-semibold text-[var(--foreground)]">Look for: </span>
        {current.lookFor}{" "}
        <a href="/discoveries" className="font-medium text-[var(--accent-text)] underline tall-desk:hidden">
          All places
        </a>
      </p>
      <div className="mt-3 hidden items-center justify-between gap-2 tall-desk:flex">
        <button
          type="button"
          onClick={() => go(-1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[color:var(--border-soft)] px-3 font-medium hover:bg-[var(--surface-soft)]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Previous
        </button>
        <a href="/discoveries" className="text-xs font-medium text-[var(--accent-text)] underline">
          All places
        </a>
        <button
          type="button"
          onClick={() => go(1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-semibold text-[var(--on-accent)]"
        >
          Next
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
