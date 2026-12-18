"use client";

import { useEffect, useState } from "react";
import type { Coordinates } from "@/types";
import { fetchElevationGrid } from "@/lib/lidar-terrain";
import { isInsideUs3depBounds } from "@/lib/map-layers";
import { SADDLE_GRID_SIZE, SADDLE_GRID_SPACING_M, findSaddles, type Saddle } from "@/lib/saddles";

export type SaddleCheck = "idle" | "checking" | "done" | "failed" | "outside" | "offline";

// Results for spots already checked this session, so switching tabs doesn't refetch.
const cache = new Map<string, Saddle[]>();
const keyFor = (c: Coordinates) => `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`;

/** Saddles within about half a mile of the spot, read from 3DEP on this device. */
export function useSaddles(coords: Coordinates | null, enabled: boolean): { check: SaddleCheck; saddles: Saddle[] } {
  const key = coords ? keyFor(coords) : null;
  const [state, setState] = useState<{ key: string | null; check: SaddleCheck; saddles: Saddle[] }>({
    key: null,
    check: "idle",
    saddles: [],
  });

  useEffect(() => {
    if (!enabled || !coords || !key) return;
    const cached = cache.get(key);
    if (cached) {
      setState({ key, check: "done", saddles: cached });
      return;
    }
    if (!isInsideUs3depBounds(coords.lat, coords.lng)) {
      setState({ key, check: "outside", saddles: [] });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ key, check: "offline", saddles: [] });
      return;
    }
    let cancelled = false;
    setState({ key, check: "checking", saddles: [] });
    fetchElevationGrid(coords, SADDLE_GRID_SIZE, SADDLE_GRID_SPACING_M)
      .then((values) => {
        if (cancelled) return;
        if (!values) {
          setState({ key, check: "failed", saddles: [] });
          return;
        }
        const saddles = findSaddles(values);
        cache.set(key, saddles);
        setState({ key, check: "done", saddles });
      })
      .catch(() => {
        if (!cancelled) setState({ key, check: "failed", saddles: [] });
      });
    return () => {
      cancelled = true;
    };
    // coords is read through key, which changes whenever the spot does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  if (state.key !== key) return { check: enabled ? "checking" : "idle", saddles: [] };
  return { check: state.check, saddles: state.saddles };
}
