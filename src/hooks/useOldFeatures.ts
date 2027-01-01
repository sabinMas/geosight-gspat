"use client";

import { useCallback, useEffect, useState } from "react";
import type { Coordinates } from "@/types";
import { fetchOverpass } from "@/lib/overpass";
import { buildOldFeaturesQuery, parseOldFeatures, type OldFeature } from "@/lib/old-features";

export type OldFeaturesCheck = "idle" | "checking" | "done" | "failed" | "offline";

const cache = new Map<string, OldFeature[]>();

function keyFor(coords: Coordinates): string {
  return `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`;
}

/** Old mapped features near the spot, looked up from this device when asked. */
export function useOldFeatures(coords: Coordinates | null): {
  check: OldFeaturesCheck;
  features: OldFeature[];
  run: () => void;
} {
  const key = coords ? keyFor(coords) : null;
  const [state, setState] = useState<{ key: string | null; check: OldFeaturesCheck; features: OldFeature[] }>({
    key: null,
    check: "idle",
    features: [],
  });

  useEffect(() => {
    if (!key) return;
    const cached = cache.get(key);
    setState(cached ? { key, check: "done", features: cached } : { key, check: "idle", features: [] });
  }, [key]);

  const run = useCallback(() => {
    if (!coords || !key) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setState({ key, check: "offline", features: [] });
      return;
    }
    setState({ key, check: "checking", features: [] });
    fetchOverpass(buildOldFeaturesQuery(coords), 3600, { near: coords, patient: true })
      .then((json) => {
        const features = parseOldFeatures(json, coords);
        cache.set(key, features);
        setState((current) => (current.key === key ? { key, check: "done", features } : current));
      })
      .catch(() => {
        setState((current) => (current.key === key ? { key, check: "failed", features: [] } : current));
      });
    // coords is read through key, which changes whenever the spot does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (state.key !== key) return { check: "idle", features: [], run };
  return { check: state.check, features: state.features, run };
}
