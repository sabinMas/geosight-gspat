"use client";

import { useEffect, useState } from "react";
import type { Viewer } from "cesium";
import { Orbit, Square } from "lucide-react";
import type { Coordinates } from "@/types";
import { useOrbitFlyover } from "@/hooks/useOrbitFlyover";

interface OrbitFlyoverButtonProps {
  viewerRef: React.RefObject<Viewer | null>;
  viewerReady: boolean;
  center: Coordinates;
}

/**
 * "Fly around" circles the 3D camera around the selected spot, so you can see
 * the ground from every side without dragging. Touching the globe stops it.
 */
export function OrbitFlyoverButton({ viewerRef, viewerReady, center }: OrbitFlyoverButtonProps) {
  const [orbiting, setOrbiting] = useState(false);

  // A new spot ends the orbit; the globe flies to the new spot on its own.
  useEffect(() => {
    setOrbiting(false);
  }, [center.lat, center.lng]);

  useOrbitFlyover({
    viewerRef,
    viewerReady,
    center,
    active: orbiting,
    onStop: () => setOrbiting(false),
  });

  return (
    <button
      type="button"
      onClick={() => setOrbiting((on) => !on)}
      aria-pressed={orbiting}
      disabled={!viewerReady}
      title={orbiting ? "Stop flying around" : "Fly around this spot"}
      className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-4 text-sm font-semibold text-[var(--foreground)] shadow-lg backdrop-blur disabled:opacity-50"
    >
      {orbiting ? (
        <Square className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Orbit className="h-4 w-4" aria-hidden="true" />
      )}
      {orbiting ? "Stop" : "Fly around"}
    </button>
  );
}
