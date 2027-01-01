"use client";

import { useCallback, useEffect, useState } from "react";
import { BookmarkCheck, BookmarkPlus, ChevronDown, MapPin } from "lucide-react";
import type { Coordinates, GeodataResult } from "@/types";
import {
  describeSavedAge,
  isBriefPinned,
  listSavedBriefs,
  pinBrief,
  unpinBrief,
  type SavedBrief,
} from "@/lib/offline-briefs";
import { cn } from "@/lib/utils";

interface SavedOnPhoneProps {
  /** The brief on screen, if any. */
  geodata: GeodataResult | null;
  /** The pin itself, kept exactly; the brief's own coordinates are rounded. */
  spot?: Coordinates | null;
  locationName: string;
  locationReady: boolean;
  online: boolean;
  /** True while the brief on screen is itself a saved copy. */
  showingSavedCopy: boolean;
  onOpen: (coords: Coordinates, name: string) => void;
}

/** Briefs within this distance of the spot on screen are the same spot. */
const SAME_SPOT_DEG = 0.0005;

function briefTitle(entry: SavedBrief): string {
  if (entry.name) return entry.name;
  return `${entry.lat.toFixed(4)}, ${entry.lng.toFixed(4)}`;
}

function briefDetail(entry: SavedBrief): string {
  const county = entry.data?.demographics?.countyName;
  const state = entry.data?.demographics?.stateCode;
  const place = !entry.name && county ? `${county}${state ? `, ${state}` : ""} · ` : "";
  return `${place}${entry.pinned ? "Kept" : "Recent"}, saved ${describeSavedAge(entry.savedAt)}`;
}

/**
 * Keep the brief on screen on this phone, and list the briefs already here so
 * they can be opened with no signal.
 */
export function SavedOnPhone({
  geodata,
  spot: pin = null,
  locationName,
  locationReady,
  online,
  showingSavedCopy,
  onOpen,
}: SavedOnPhoneProps) {
  const [entries, setEntries] = useState<SavedBrief[]>([]);
  const [pinned, setPinned] = useState(false);
  const [open, setOpen] = useState(!online);
  const spot = geodata ? (pin ?? geodata.coordinates) : null;

  const refresh = useCallback(() => {
    setEntries(listSavedBriefs());
    setPinned(spot ? isBriefPinned(spot.lat, spot.lng) : false);
  }, [spot]);

  // Briefs are saved in the background as they load, so re-read when the
  // brief on screen changes.
  useEffect(() => {
    refresh();
  }, [refresh, geodata]);

  // Open the list by itself when the signal drops.
  useEffect(() => {
    if (!online) setOpen(true);
  }, [online]);

  const toggleKeep = () => {
    if (!spot || !geodata) return;
    if (pinned) unpinBrief(spot.lat, spot.lng);
    else pinBrief(spot.lat, spot.lng, locationReady ? locationName : null, geodata);
    refresh();
  };

  const others = entries.filter(
    (entry) =>
      !spot ||
      Math.abs(entry.lat - spot.lat) > SAME_SPOT_DEG ||
      Math.abs(entry.lng - spot.lng) > SAME_SPOT_DEG,
  );

  return (
    <div className="space-y-2">
      {locationReady && geodata && spot && !showingSavedCopy ? (
        <button
          type="button"
          onClick={toggleKeep}
          aria-pressed={pinned}
          className={cn(
            "flex min-h-11 w-full items-center justify-center gap-2 rounded-full border px-4 text-sm font-semibold transition",
            pinned
              ? "border-[color:var(--accent-strong)] text-[var(--accent-text)]"
              : "border-[color:var(--border-soft)] text-[var(--foreground)]",
          )}
        >
          {pinned ? <BookmarkCheck className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
          {pinned ? "Kept on this phone. Tap to remove" : "Keep this brief on my phone"}
        </button>
      ) : null}

      {others.length > 0 ? (
        <div className="rounded-2xl border border-[color:var(--border-soft)]">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className="flex min-h-11 w-full items-center justify-between px-4 text-sm font-semibold text-[var(--foreground)]"
          >
            <span>
              On this phone ({others.length})
              {!online ? <span className="ml-2 font-normal text-[var(--muted-foreground)]">opens with no signal</span> : null}
            </span>
            <ChevronDown className={cn("h-4 w-4 transition", open ? "rotate-180" : "")} />
          </button>
          {open ? (
            <ul className="divide-y divide-[color:var(--border-soft)] border-t border-[color:var(--border-soft)]">
              {others.map((entry) => (
                <li key={`${entry.lat},${entry.lng},${entry.savedAt}`}>
                  <button
                    type="button"
                    onClick={() => onOpen({ lat: entry.lat, lng: entry.lng }, entry.name ?? briefTitle(entry))}
                    className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left"
                  >
                    <MapPin
                      className={cn(
                        "h-4 w-4 shrink-0",
                        entry.pinned ? "text-[var(--accent-text)]" : "text-[var(--muted-foreground)]",
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-[var(--foreground)]">{briefTitle(entry)}</span>
                      <span className="block truncate text-xs text-[var(--muted-foreground)]">{briefDetail(entry)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
