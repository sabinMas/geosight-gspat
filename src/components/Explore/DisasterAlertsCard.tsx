"use client";

import {
  Activity,
  AlertTriangle,
  CloudRain,
  Droplets,
  ExternalLink,
  Flame,
  Wind,
} from "lucide-react";
import { WorkspaceCardShell } from "@/components/Explore/WorkspaceCardShell";
import { TrustSummaryPanel } from "@/components/Source/TrustSummaryPanel";
import { summarizeSourceTrust } from "@/lib/source-trust";
import { alertBadge, NEARBY_DISASTER_KM, nearbyDisasters } from "@/lib/disaster-alerts";
import { ALERTS_OUTSIDE, ALERTS_UNCHECKED, checkWeatherAlerts } from "@/lib/weather-watch";
import { GeodataResult, GdacsAlertSummaryItem, NwsAlertItem } from "@/types";

interface DisasterAlertsCardProps {
  geodata: GeodataResult | null;
}

function eventIcon(eventType: string) {
  const t = eventType.toUpperCase();
  if (t === "TC") return Wind;
  if (t === "EQ") return Activity;
  if (t === "FL") return CloudRain;
  if (t === "DR") return Droplets;
  if (t === "WF" || t === "VO") return Flame;
  return AlertTriangle;
}

function alertLevelClasses(level: string) {
  const l = level.toLowerCase();
  if (l === "red")
    return {
      badge: "bg-[var(--danger-soft)] border-[color:var(--danger-border)] text-[var(--danger-foreground)]",
      row: "border-[color:var(--danger-border)] bg-[var(--danger-soft)]",
    };
  if (l === "orange")
    return {
      badge: "bg-[var(--warning-soft)] border-[color:var(--warning-border)] text-[var(--warning-foreground)]",
      row: "border-[color:var(--warning-border)] bg-[var(--warning-soft)]",
    };
  return {
    badge: "bg-[var(--surface-soft)] border-[color:var(--border-soft)] text-[var(--foreground)]",
    row: "border-[color:var(--border-soft)] bg-[var(--surface-soft)]",
  };
}

function formatAlertDate(dateStr: string | null): string | null {
  if (!dateStr) return null;
  try {
    return new Date(dateStr).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return null;
  }
}

function AlertRow({ alert }: { alert: GdacsAlertSummaryItem }) {
  const classes = alertLevelClasses(alert.alertLevel);
  const Icon = eventIcon(alert.eventType);
  const fromDate = formatAlertDate(alert.fromDate);
  const toDate = formatAlertDate(alert.toDate ?? alert.datemodified);

  return (
    <div className={`rounded-[1.25rem] border p-4 ${classes.row}`}>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-current bg-[var(--surface-overlay)] opacity-70">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--foreground)] leading-snug" title={alert.eventLabel || alert.eventType}>
              {alert.eventLabel || alert.eventType}
            </span>
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.12em] cursor-default pointer-events-none select-none ${classes.badge}`}
            >
              {alert.alertLevel}
            </span>
          </div>
          <div className="text-xs text-[var(--muted-foreground)]">
            {alert.country}
            {alert.distanceKm !== null
              ? ` · ${alert.distanceKm.toFixed(0)} km from search point`
              : ""}
            {fromDate ? ` · ${fromDate}${toDate && toDate !== fromDate ? ` – ${toDate}` : ""}` : ""}
          </div>
          {alert.description ? (
            <p className="text-xs leading-5 text-[var(--foreground)] opacity-75">
              {alert.description}
            </p>
          ) : null}
        </div>
        {alert.reportUrl ? (
          <a
            href={alert.reportUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View GDACS report for ${alert.eventLabel || alert.eventType}`}
            className="mt-0.5 shrink-0 flex h-8 w-8 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        ) : null}
      </div>
    </div>
  );
}

function nwsSeverityClasses(severity: string) {
  const s = severity.toLowerCase();
  if (s === "extreme" || s === "severe")
    return "border-[color:var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-foreground)]";
  if (s === "moderate")
    return "border-[color:var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-foreground)]";
  return "border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--foreground)]";
}

function NwsAlertRow({ alert }: { alert: NwsAlertItem }) {
  const classes = nwsSeverityClasses(alert.severity);
  // NWS "expires" is when this message lapses; "ends" is when the hazard is expected to end.
  const endTime = alert.ends ?? alert.expires;
  const expires = endTime
    ? new Date(endTime).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  return (
    <div className={`rounded-[1.25rem] border p-3 ${classes}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--foreground)] leading-snug">
              {alert.event}
            </span>
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.12em] cursor-default pointer-events-none select-none ${classes}`}
            >
              {alert.severity}
            </span>
          </div>
          <div className="mt-1 text-xs text-[var(--muted-foreground)] line-clamp-1">
            {alert.areaDesc}
            {expires ? ` · until ${expires}` : ""}
          </div>
          {alert.headline ? (
            <p className="mt-1 text-xs leading-5 text-[var(--foreground)] opacity-75 line-clamp-2">
              {alert.headline}
            </p>
          ) : null}
        </div>
        {alert.url ? (
          <a
            href={alert.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View NWS details for ${alert.event}`}
            className="mt-0.5 shrink-0 flex h-8 w-8 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-[var(--muted-foreground)] transition hover:text-[var(--foreground)]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        ) : null}
      </div>
    </div>
  );
}

const BADGE_TONES = {
  red: "border-[color:var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-foreground)]",
  orange: "border-[color:var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-foreground)]",
  neutral: "border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--foreground)]",
};

export function DisasterAlertsCard({ geodata }: DisasterAlertsCardProps) {
  if (!geodata) {
    return (
      <WorkspaceCardShell eyebrow="Alerts" title="Live disaster alerts" loading={true} />
    );
  }

  const { hazardAlerts } = geodata;
  const sources = [geodata.sources.weatherAlerts, geodata.sources.hazardAlerts];
  const trustSummary = summarizeSourceTrust(sources, "Disaster alerts");
  const local = checkWeatherAlerts(geodata);
  const nearby = nearbyDisasters(hazardAlerts);
  const farFeatured = (hazardAlerts?.featuredAlerts ?? []).filter(
    (alert) => !nearby.some((other) => other.eventId === alert.eventId && other.episodeId === alert.episodeId),
  );
  const badge = alertBadge(local, hazardAlerts);

  return (
    <WorkspaceCardShell
      eyebrow="Alerts"
      title="Live disaster alerts"
      headerExtra={
        <div
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-semibold ${BADGE_TONES[badge.tone]}`}
        >
          {badge.text}
        </div>
      }
    >
      {/* Official weather alerts for this spot, whether or not GDACS answered */}
      <div className="space-y-2">
        <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
          At this spot (National Weather Service)
        </div>
        {local.state === "active" ? (
          local.alerts.map((alert) => <NwsAlertRow key={alert.id} alert={alert} />)
        ) : (
          <p className="text-sm leading-6 text-[var(--muted-foreground)]">
            {local.state === "none"
              ? "No weather alerts for this spot."
              : local.state === "outside"
                ? ALERTS_OUTSIDE
                : ALERTS_UNCHECKED}
          </p>
        )}
      </div>

      {nearby.length > 0 ? (
        <div className="space-y-2">
          <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
            Within {NEARBY_DISASTER_KM} km (GDACS)
          </div>
          {nearby.map((alert) => (
            <AlertRow key={`${alert.eventId}-${alert.episodeId}`} alert={alert} />
          ))}
        </div>
      ) : null}

      {hazardAlerts ? (
        <>
          {hazardAlerts.totalCurrentAlerts > 0 && (
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                Worldwide right now (GDACS)
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  [hazardAlerts.totalCurrentAlerts, "Active alerts"],
                  [hazardAlerts.elevatedCurrentAlerts, "Orange or Red"],
                  [hazardAlerts.redCurrentAlerts, "Red"],
                ].map(([count, label]) => (
                  <div
                    key={label}
                    className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4 text-center"
                  >
                    <div className="text-2xl font-semibold text-[var(--foreground)]">{count}</div>
                    <div className="mt-1 text-xs text-[var(--muted-foreground)]">{label}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {hazardAlerts.totalCurrentAlerts === 0 ? (
            <p className="text-sm leading-6 text-[var(--muted-foreground)]">
              GDACS lists no active disasters anywhere in the world right now.
            </p>
          ) : null}

          {farFeatured.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                Most serious elsewhere in the world
              </div>
              {farFeatured.map((alert) => (
                <AlertRow key={`${alert.eventId}-${alert.episodeId}`} alert={alert} />
              ))}
            </div>
          ) : null}

          {/* Nearest alert callout */}
          {hazardAlerts.nearestAlert &&
            nearby.length === 0 &&
            !hazardAlerts.featuredAlerts.some(
              (a) =>
                a.eventId === hazardAlerts.nearestAlert!.eventId &&
                a.episodeId === hazardAlerts.nearestAlert!.episodeId,
            ) && (
              <div className="space-y-2">
                <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                  Nearest to this spot
                </div>
                <AlertRow alert={hazardAlerts.nearestAlert} />
              </div>
            )}
        </>
      ) : (
        <p className="text-sm leading-6 text-[var(--muted-foreground)]">
          Couldn&apos;t reach the worldwide disaster feed (GDACS) just now.
        </p>
      )}

      <TrustSummaryPanel
        summary={trustSummary}
        sources={sources}
        note="Weather alerts come from the US National Weather Service. GDACS (Global Disaster Alert and Coordination System) is a UN and EU feed of earthquakes, floods, cyclones, droughts and wildfires for the whole world."
      />
    </WorkspaceCardShell>
  );
}
