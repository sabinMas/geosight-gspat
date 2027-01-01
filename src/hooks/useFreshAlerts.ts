"use client";

import { useEffect, useRef } from "react";
import { fetchFreshAlerts, markAlertsUnchecked, mergeFreshAlerts } from "@/lib/fresh-alerts";
import type { GeodataResult } from "@/types";

const REFRESH_MS = 5 * 60 * 1000;
const TICK_MS = 60 * 1000;

/**
 * Checks National Weather Service alerts when a brief opens, every 5 minutes
 * while it is on screen, and when the visitor comes back to the tab. The brief
 * itself can be an hour old, and a tornado warning rarely lasts that long.
 */
export function useFreshAlerts({
  lat,
  lng,
  enabled,
  apply,
}: {
  lat: number;
  lng: number;
  enabled: boolean;
  /** Folds the answer into the brief for this spot, if it is still the one on screen. */
  apply: (change: (geodata: GeodataResult) => GeodataResult) => void;
}) {
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let triedAt = 0;

    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - triedAt < REFRESH_MS) return;
      triedAt = Date.now();
      fetchFreshAlerts({ lat, lng }).then(
        (fresh) => {
          if (active) applyRef.current((geodata) => mergeFreshAlerts(geodata, fresh));
        },
        (error) => {
          console.warn("[weather-alerts] check from this device failed:", error);
          if (active) applyRef.current(markAlertsUnchecked);
        },
      );
    };

    check();
    const timer = window.setInterval(check, TICK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [lat, lng, enabled]);
}
