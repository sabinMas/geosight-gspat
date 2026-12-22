"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  DISCOVERY_PARAM,
  LIDAR_DISCOVERIES,
  discoveryById,
  stepDiscovery,
  type LidarDiscovery,
} from "@/lib/lidar-discoveries";

interface DiscoveryTourCardProps {
  /** Move the explorer to a place: select the spot and load its brief. */
  onGo: (discovery: LidarDiscovery) => void;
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
export function DiscoveryTourCard({ onGo }: DiscoveryTourCardProps) {
  const searchParams = useSearchParams();
  const [current, setCurrent] = useState<LidarDiscovery | null>(null);

  // Read the starting place once; after that the card owns which place is shown.
  useEffect(() => {
    setCurrent(discoveryById(searchParams.get(DISCOVERY_PARAM)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      className="pointer-events-auto fixed bottom-24 left-1/2 z-40 w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-panel)] p-4 text-sm text-[var(--foreground)] shadow-xl backdrop-blur lg:bottom-8"
      role="region"
      aria-label="LiDAR discovery tour"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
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
      <p className="mt-2 leading-6 text-[var(--muted-foreground)]">
        <span className="font-semibold text-[var(--foreground)]">Look for: </span>
        {current.lookFor}
      </p>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => go(-1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[color:var(--border-soft)] px-3 font-medium hover:bg-[var(--surface-soft)]"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Previous
        </button>
        <a href="/discoveries" className="text-xs font-medium text-[var(--accent)] underline">
          All places
        </a>
        <button
          type="button"
          onClick={() => go(1)}
          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[var(--accent)] px-4 font-semibold text-[var(--accent-foreground)]"
        >
          Next
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
