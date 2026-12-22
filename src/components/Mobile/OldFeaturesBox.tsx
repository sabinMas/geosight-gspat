"use client";

import type { Coordinates } from "@/types";
import { useOldFeatures } from "@/hooks/useOldFeatures";
import {
  OLD_FEATURES_RADIUS_M,
  OLD_FEATURE_LABELS,
  describeOldFeatureDistance,
} from "@/lib/old-features";

/**
 * "Old features near here": mines, ruins, old railroad grades and townsites
 * people have mapped nearby, as places to look at on the bare-earth layers.
 */
export function OldFeaturesBox({ coords }: { coords: Coordinates }) {
  const { check, features, run } = useOldFeatures(coords);
  const radiusMi = (OLD_FEATURES_RADIUS_M / 1609.344).toFixed(1);
  const status =
    check === "checking"
      ? "Looking for old mapped features nearby…"
      : check === "offline"
        ? "This lookup needs signal."
        : check === "failed"
          ? "OpenStreetMap didn't answer just now. Try again in a minute."
          : check === "done" && features.length === 0
            ? `Nothing old is mapped within about ${radiusMi} mi. That doesn't mean nothing is there.`
            : null;

  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">Old features nearby</div>
      {check === "idle" ? (
        <button
          type="button"
          onClick={run}
          className="mt-1 min-h-11 w-full rounded-full border border-[color:var(--border-soft)] text-sm font-medium text-[var(--foreground)]"
        >
          What old features are mapped near here?
        </button>
      ) : status ? (
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-sm text-[var(--muted-foreground)]">{status}</p>
          {check === "failed" ? (
            <button
              type="button"
              onClick={run}
              className="min-h-9 shrink-0 rounded-full border border-[color:var(--border-soft)] px-3 text-xs font-medium text-[var(--foreground)]"
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : (
        <ul className="mt-1 space-y-1 text-sm text-[var(--foreground)]">
          {features.map((feature) => (
            <li key={feature.id}>
              {OLD_FEATURE_LABELS[feature.kind]}
              {feature.name ? `: ${feature.name}` : ""}
              <span className="text-[var(--muted-foreground)]">
                {" "}· {describeOldFeatureDistance(feature)}
                {feature.isLine ? " (middle of the mapped line or area)" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] leading-4 text-[var(--muted-foreground)]">
        Mapped by people on OpenStreetMap, within about {radiusMi} mi. Turn on the bare-earth hillshade to look for
        their shapes. Many are on private land or protected: look, don&apos;t dig.
      </p>
    </div>
  );
}
