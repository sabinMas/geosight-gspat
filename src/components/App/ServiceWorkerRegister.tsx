"use client";

import { useEffect } from "react";

/**
 * Registers /sw.js so GeoSight opens from the home screen with no signal and
 * keeps map tiles for recent areas. Production builds only, so local dev
 * never serves stale code.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let cancelled = false;
    const register = async () => {
      try {
        await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const ready = await navigator.serviceWorker.ready;
        if (cancelled) return;
        // Hand over the app files this page loaded before the worker took
        // over, so the next visit with no signal has all of them.
        const urls = performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((name) => name.startsWith(`${window.location.origin}/_next/static/`));
        ready.active?.postMessage({ type: "geosight:warm", urls });
      } catch {
        // Private mode or an old browser: the app still works with signal.
      }
    };

    // Wait for the page to finish loading so the worker doesn't compete with it.
    if (document.readyState === "complete") void register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
