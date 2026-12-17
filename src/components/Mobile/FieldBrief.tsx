"use client";

import type { GeodataResult } from "@/types";
import { describeSavedAge } from "@/lib/offline-briefs";

interface FieldBriefProps {
  geodata: GeodataResult | null;
  loading: boolean;
  savedBriefAt: number | null;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function fahrenheit(celsius: number | null | undefined): string {
  return typeof celsius === "number" ? `${Math.round((celsius * 9) / 5 + 32)}°F` : "—";
}

function feet(meters: number | null | undefined): string {
  return typeof meters === "number"
    ? `${Math.round(meters * 3.28084).toLocaleString()} ft`
    : "—";
}

function mph(kph: number | null | undefined): string {
  return typeof kph === "number" ? `${Math.round(kph * 0.621371)} mph` : "—";
}

function compass(degrees: number | null | undefined): string {
  if (typeof degrees !== "number" || Number.isNaN(degrees)) return "";
  return COMPASS[Math.round(((degrees % 360) / 45)) % 8];
}

function titleCase(value: string): string {
  return value.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

function terrainSourceLabel(terrain: GeodataResult["terrainDerivatives"]) {
  if (terrain?.source === "usgs_3dep_10m") return "USGS 3DEP 10 m";
  if (terrain?.source === "mapzen_30m") return "30 m global";
  return null;
}

const KIND_LABELS: Record<string, string> = {
  track: "dirt track",
  service: "service road",
  unclassified: "minor road",
  residential: "residential road",
  footway: "footpath",
  bridleway: "horse trail",
  path: "trail",
  water: "lake or pond",
  lake: "lake",
  pond: "pond",
  reservoir: "reservoir",
};

function miles(km: number): string {
  const mi = km * 0.621371;
  if (mi < 0.1) return `${Math.round(km * 3280.84 / 10) * 10} ft`;
  return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}

function accessLine(
  feature: { name: string | null; kind: string; distanceKm: number } | null,
  radiusM: number,
): string {
  if (!feature) return `None mapped within ${miles(radiusM / 1000)}`;
  const kind = KIND_LABELS[feature.kind] ?? feature.kind;
  return `${feature.name ? `${feature.name} (${kind})` : titleCase(kind)}, ${miles(feature.distanceKm)}`;
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
        {label}
      </div>
      <div className="text-lg font-semibold leading-tight text-[var(--foreground)] tabular-nums">
        {value}
      </div>
      {detail ? (
        <div className="truncate text-xs text-[var(--muted-foreground)]">{detail}</div>
      ) : null}
    </div>
  );
}

/** The few facts someone standing at the spot needs, sized for a phone. */
export function FieldBrief({ geodata, loading, savedBriefAt }: FieldBriefProps) {
  if (!geodata) {
    return (
      <p className="text-sm text-[var(--muted-foreground)]">
        {loading ? "Loading the brief for this spot…" : "Drop a pin or use your location to see the brief."}
      </p>
    );
  }

  const today = geodata.weatherForecast?.[0];
  const nextDays = (geodata.weatherForecast ?? []).slice(1, 4);
  const terrain = geodata.terrainDerivatives;
  const alerts = geodata.weatherAlerts?.alerts ?? [];
  const fires = geodata.hazards?.activeFireCount7d ?? null;
  const gauge = geodata.streamGauges?.[0];
  const alertEnd = alerts[0] ? (alerts[0].ends ?? alerts[0].expires) : null;
  const alertEndLabel = alertEnd
    ? new Date(alertEnd).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <div className="space-y-3">
      {alerts.length > 0 ? (
        <div role="status" className="rounded-2xl border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-[var(--foreground)]">
          <span className="font-semibold">{alerts[0].event}</span>
          {alerts.length > 1 ? ` and ${alerts.length - 1} more weather alerts` : ""} in effect here
          {alertEndLabel ? ` until ${alertEndLabel}` : ""}.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Now"
          value={fahrenheit(geodata.climate?.currentTempC)}
          detail={[today?.conditionLabel, mph(geodata.climate?.windSpeedKph)].filter(Boolean).join(", ")}
        />
        <Stat label="Elevation" value={feet(geodata.elevationMeters)} />
        <Stat
          label="Slope"
          value={typeof terrain?.slopeDegrees === "number" ? `${Math.round(terrain.slopeDegrees)}°` : "—"}
          detail={[
            terrain?.aspectDegrees != null ? `Faces ${compass(terrain.aspectDegrees)}` : null,
            terrainSourceLabel(terrain),
          ]
            .filter(Boolean)
            .join(" · ") || undefined}
        />
        <Stat
          label="Fires nearby"
          value={fires === null ? "—" : String(fires)}
          detail="Satellite detections, last 7 days"
        />
      </div>

      {nextDays.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 text-center">
          {nextDays.map((day) => (
            <div key={day.date} className="rounded-2xl bg-[var(--surface-soft)] px-2 py-2">
              <div className="text-xs font-semibold text-[var(--foreground)]">{day.dayLabel}</div>
              <div className="text-sm tabular-nums text-[var(--foreground)]">
                {fahrenheit(day.highTempC)} / {fahrenheit(day.lowTempC)}
              </div>
              <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                {[day.conditionLabel, typeof day.precipitationProbability === "number" && day.precipitationProbability >= 10 ? `${day.precipitationProbability}%` : null]
                  .filter(Boolean)
                  .join(", ")}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {geodata.fieldAccess ? (
        <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
          <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
            Getting in
          </div>
          <dl className="mt-1 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 text-sm text-[var(--foreground)]">
            <dt className="text-[var(--muted-foreground)]">Road</dt>
            <dd>{accessLine(geodata.fieldAccess.nearestRoad, geodata.fieldAccess.searchRadiusM)}</dd>
            <dt className="text-[var(--muted-foreground)]">Trail</dt>
            <dd>{accessLine(geodata.fieldAccess.nearestTrail, geodata.fieldAccess.searchRadiusM)}</dd>
            <dt className="text-[var(--muted-foreground)]">Water</dt>
            <dd>{accessLine(geodata.fieldAccess.nearestWater, geodata.fieldAccess.searchRadiusM)}</dd>
            <dt className="text-[var(--muted-foreground)]">Trailheads</dt>
            <dd>
              {geodata.fieldAccess.trailheadCount} within {miles(geodata.fieldAccess.trailheadRadiusM / 1000)}
            </dd>
          </dl>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            Straight-line distances from OpenStreetMap. Mapped is not the same as open to the public.
          </div>
        </div>
      ) : null}

      {gauge ? (
        <p className="text-sm text-[var(--foreground)]">
          Nearest stream gauge: {titleCase(gauge.siteName)} ({gauge.distanceKm.toFixed(1)} km away)
          {typeof gauge.dischargeCfs === "number"
            ? `, flowing ${Math.round(gauge.dischargeCfs).toLocaleString()} cfs.`
            : "."}
        </p>
      ) : null}

      <p className="text-[11px] leading-4 text-[var(--muted-foreground)]">
        {savedBriefAt
          ? `Saved on this phone ${describeSavedAge(savedBriefAt)}. It will refresh when you have signal. `
          : "Live data while you have signal, and saved on this phone for when you don't. "}
        Not for navigation.
      </p>
    </div>
  );
}
