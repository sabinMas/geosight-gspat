"use client";

import { useCallback, useEffect, useState } from "react";
import type { Coordinates } from "@/types";
import { isInsideUs3depBounds } from "@/lib/map-layers";
import { getSpotGrid, spotGridKey } from "@/lib/spot-grid";
import { computeViewshed, type Viewshed } from "@/lib/viewshed";

export type ViewCheck = "idle" | "checking" | "done" | "failed" | "outside" | "offline";

const cache = new Map<string, Viewshed>();

/** What you can see from the spot on bare ground, worked out on this device when asked. */
export function useViewshed(coords: Coordinates | null): {
  check: ViewCheck;
  view: Viewshed | null;
  run: () => void;
} {
  const key = coords ? spotGridKey(coords) : null;
  const [state, setState] = useState<{ key: string | null; check: ViewCheck; view: Viewshed | null }>({
    key: null,
    check: "idle",
    view: null,
  });

  // A spot already checked this session shows its answer straight away.
  useEffect(() => {
    if (!key) return;
    const cached = cache.get(key);
    setState(cached ? { key, check: "done", view: cached } : { key, check: "idle", view: null });
  }, [key]);

  const run = useCallback(() => {
    if (!coords || !key) return;
    if (!isInsideUs3depBounds(coords.lat, coords.lng)) {
      setState({ key, check: "outside", view: null });
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ key, check: "offline", view: null });
      return;
    }
    setState({ key, check: "checking", view: null });
    getSpotGrid(coords).then((values) => {
      const view = values ? computeViewshed(values) : null;
      if (view) cache.set(key, view);
      setState((current) =>
        current.key === key ? { key, check: view ? "done" : "failed", view } : current,
      );
    });
    // coords is read through key, which changes whenever the spot does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (state.key !== key) return { check: "idle", view: null, run };
  return { check: state.check, view: state.view, run };
}
