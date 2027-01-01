"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Viewer } from "cesium";
import { Layers } from "lucide-react";
import {
  LIDAR_OVERLAYS,
  LIDAR_SOURCE_NOTE,
  NOT_FOR_NAVIGATION_NOTE,
  type LidarOverlayId,
} from "@/lib/map-layers";
import {
  DEFAULT_LIDAR_OVERLAYS,
  readStoredLidarOverlays,
  writeStoredLidarOverlays,
} from "@/lib/lidar-overlay-prefs";
import { SWIPE_DEFAULT, swipeFromKey, swipePercentFromPointer } from "@/lib/swipe";
import { useCesiumLidarLayers } from "@/hooks/useCesiumLidarLayers";
import { cn } from "@/lib/utils";

interface GlobeLidarPanelProps {
  viewerRef: React.RefObject<Viewer | null>;
  viewerReady: boolean;
  /** Hidden while driving, so the HUD has the screen. */
  hidden?: boolean;
  /** A demo step turns the forest vs bare earth split on or off. */
  forestSwipe?: boolean;
}

/**
 * LiDAR layers for the 3D globe: the same 3DEP bare-earth hillshade, slope and
 * contours as the 2D map, draped over the terrain, plus a forest vs bare-earth
 * swipe. The overlay choice is shared with the 2D map.
 */
export function GlobeLidarPanel({ viewerRef, viewerReady, hidden = false, forestSwipe }: GlobeLidarPanelProps) {
  const [overlays, setOverlays] = useState<LidarOverlayId[]>(DEFAULT_LIDAR_OVERLAYS);
  const [restored, setRestored] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [swipeOn, setSwipeOn] = useState(false);
  const [swipePercent, setSwipePercent] = useState(SWIPE_DEFAULT);
  const frameRef = useRef<HTMLDivElement | null>(null);
  /** The part of the map the side panels leave open. */
  const openMapRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  // Restore the saved choice after mount, to avoid an SSR mismatch.
  useEffect(() => {
    setOverlays(readStoredLidarOverlays());
    setRestored(true);
  }, []);

  useEffect(() => {
    if (restored) writeStoredLidarOverlays(overlays);
  }, [overlays, restored]);

  useCesiumLidarLayers({
    viewerRef,
    viewerReady,
    active: restored ? overlays : [],
    swipePercent: swipeOn ? swipePercent : null,
  });

  const toggleOverlay = useCallback((id: LidarOverlayId) => {
    setOverlays((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }, []);

  useEffect(() => {
    if (forestSwipe === undefined) return;
    setSwipeOn(forestSwipe);
    if (forestSwipe) setPanelOpen(false);
  }, [forestSwipe]);

  const moveDivider = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSwipePercent(swipePercentFromPointer(clientX, rect, openMapRef.current?.getBoundingClientRect()));
  }, []);

  if (hidden) return null;

  return (
    <div ref={frameRef} className={cn("pointer-events-none absolute inset-0 z-20", panelOpen && "z-[31]")}>
      {swipeOn ? (
        <>
          <div className="absolute inset-y-0 w-0" style={{ left: `${swipePercent}%` }}>
            <div className="absolute inset-y-0 -left-px w-0.5 bg-white/90 shadow-[0_0_6px_rgba(0,0,0,0.6)]" />
            <div
              role="slider"
              tabIndex={0}
              aria-label="Forest vs bare earth divider"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(swipePercent)}
              aria-valuetext={`${Math.round(swipePercent)}% satellite imagery`}
              onPointerDown={(event) => {
                draggingRef.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
                event.stopPropagation();
              }}
              onPointerMove={(event) => {
                if (draggingRef.current) moveDivider(event.clientX);
              }}
              onPointerUp={(event) => {
                draggingRef.current = false;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
              onKeyDown={(event) => {
                const next = swipeFromKey(event.key, swipePercent);
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                setSwipePercent(next);
              }}
              className="pointer-events-auto absolute top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 touch-none cursor-ew-resize items-center justify-center rounded-full border-2 border-white bg-black/60 text-lg text-white shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <span aria-hidden="true">⇆</span>
            </div>
          </div>
          <div ref={openMapRef} className="absolute inset-x-3 top-20 flex justify-between lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:top-32 lg:pl-40 text-xs font-semibold text-white">
            <span className="rounded-full bg-black/60 px-3 py-1">Forest (satellite)</span>
            <span className="rounded-full bg-black/60 px-3 py-1">Bare earth (3DEP LiDAR)</span>
          </div>
          <div className="absolute inset-x-0 top-28 flex justify-center px-3 lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:top-40 lg:pl-40 lg:pr-0">
            <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-black/65 py-1 pl-3 pr-1 text-xs text-white">
              <span>Bare earth covers the US. 1 m LiDAR where flown, otherwise about 10 m.</span>
              <button
                type="button"
                onClick={() => setSwipeOn(false)}
                className="min-h-9 rounded-full bg-white/15 px-3 font-semibold"
              >
                Exit swipe
              </button>
            </div>
          </div>
        </>
      ) : null}

      <div className="absolute bottom-[calc(var(--phone-controls)+1rem)] left-4 flex flex-col items-start gap-2 lg:bottom-[calc(var(--map-floor)+6.75rem)] lg:left-[var(--map-left)]">
        {panelOpen ? (
          <div
            id="globe-lidar-panel"
            className="pointer-events-auto max-h-[calc(100dvh-var(--phone-controls)-9rem)] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto lg:max-h-[calc(100dvh-23.5rem-var(--map-tour-card))] rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-panel)] p-3 text-sm text-[var(--foreground)] shadow-xl backdrop-blur"
          >
            <ul className="space-y-1">
              {LIDAR_OVERLAYS.map((overlay) => (
                <li key={overlay.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-[var(--surface-soft)]">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-text)]"
                      checked={overlays.includes(overlay.id)}
                      onChange={() => toggleOverlay(overlay.id)}
                    />
                    <span>
                      <span className="block font-medium">{overlay.label}</span>
                      <span className="block text-xs text-[var(--muted-foreground)]">
                        {overlay.description}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setSwipeOn((on) => !on);
                setPanelOpen(false);
              }}
              aria-pressed={swipeOn}
              className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[color:var(--border-soft)] px-3 py-2 text-left hover:bg-[var(--surface-soft)]"
            >
              <span>
                <span className="block font-medium">Forest vs bare earth</span>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  Drag a divider between satellite imagery and the ground under the trees.
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-[var(--accent-text)]">
                {swipeOn ? "On" : "Off"}
              </span>
            </button>
            <p className="mt-2 border-t border-[color:var(--border-soft)] pt-2 text-xs text-[var(--muted-foreground)]">
              {LIDAR_SOURCE_NOTE} Tilt the globe to see the layers on the hills. {NOT_FOR_NAVIGATION_NOTE}
            </p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
          aria-controls="globe-lidar-panel"
          className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-4 text-sm font-semibold text-[var(--foreground)] shadow-lg backdrop-blur"
        >
          <Layers className="h-4 w-4" aria-hidden="true" />
          LiDAR layers
          {overlays.length + (swipeOn ? 1 : 0) > 0 ? (
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent-text)]">
              {overlays.length + (swipeOn ? 1 : 0)}
            </span>
          ) : null}
        </button>
      </div>
    </div>
  );
}
