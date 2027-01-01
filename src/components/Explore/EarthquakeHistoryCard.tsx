"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, Cell, Tooltip, XAxis } from "recharts";
import { WorkspaceCardShell } from "@/components/Explore/WorkspaceCardShell";
import { StatePanel } from "@/components/Status/StatePanel";
import { SafeResponsiveContainer } from "@/components/ui/safe-responsive-container";
import { isExplorerMode } from "@/lib/app-mode";
import { formatDistance, unitsFor, type UnitSystem } from "@/lib/units";
import { AppMode, EarthquakeEvent, EarthquakeHistorySummary, GeodataResult } from "@/types";

interface EarthquakeHistoryCardProps {
  geodata: GeodataResult | null;
  lat: number;
  lng: number;
  appMode?: AppMode;
  onMarkersChange?: (markers: EarthquakeHistorySummary["events"]) => void;
}

function magColor(mag: number): string {
  if (mag >= 6) return "#ef4444";
  if (mag >= 5) return "#f97316";
  if (mag >= 4) return "#eab308";
  return "#38bdf8";
}

function barColor(count: number): string {
  if (count > 100) return "#ef4444";
  if (count > 40) return "#f97316";
  if (count > 10) return "#eab308";
  return "#38bdf8";
}

function formatDate(iso: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function countOf(count: number, word: string, atLeast = false): string {
  return `${count.toLocaleString("en-US")}${atLeast ? "+" : ""} ${word}${count === 1 && !atLeast ? "" : "s"}`;
}

/** What the card says about the whole window, in one place so the grammar stays right. */
export function describeQuakeHistory(history: EarthquakeHistorySummary) {
  return {
    events: countOf(history.totalCount, "event", history.capped),
    earthquakes: countOf(history.totalCount, "earthquake", history.capped),
    years: countOf(history.yearsSearched, "year"),
    // "the last year", not "the last 1 year"
    window: history.yearsSearched === 1 ? "year" : countOf(history.yearsSearched, "year"),
  };
}

/** When it was, how far off and, in the full view, how deep. */
export function describeQuakeEvent(event: EarthquakeEvent, units: UnitSystem, withDepth: boolean): string {
  const depth = withDepth && event.depth !== null ? ` · ${formatDistance(event.depth, units)} deep` : "";
  return `${formatDate(event.time)} · ${formatDistance(event.distanceKm, units)} away${depth}`;
}

export function EarthquakeHistoryCard({
  geodata,
  lat,
  lng,
  appMode = "pro",
  onMarkersChange,
}: EarthquakeHistoryCardProps) {
  const [history, setHistory] = useState<EarthquakeHistorySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [globeMarkersOn, setGlobeMarkersOn] = useState(false);

  // Only whether a brief is loaded matters here. It changes every few minutes as alerts refresh.
  const hasBrief = Boolean(geodata);

  useEffect(() => {
    if (!hasBrief || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    setLoading(true);
    setError(null);
    setHistory(null);

    const controller = new AbortController();

    fetch(`/api/earthquake-history?lat=${lat}&lng=${lng}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load earthquake history.");
        return res.json() as Promise<EarthquakeHistorySummary>;
      })
      .then((data) => {
        setHistory(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError("Earthquake history unavailable for this location.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [hasBrief, lat, lng]);

  // Clear globe markers when card unmounts
  useEffect(() => {
    return () => {
      onMarkersChange?.([]);
    };
  }, [onMarkersChange]);

  const handleGlobeToggle = () => {
    if (!history || !onMarkersChange) return;
    if (globeMarkersOn) {
      onMarkersChange([]);
      setGlobeMarkersOn(false);
    } else {
      onMarkersChange(history.events);
      setGlobeMarkersOn(true);
    }
  };

  if (!geodata) {
    return (
      <WorkspaceCardShell eyebrow="Seismic history" title="Earthquake history" loading={true} />
    );
  }

  const yearData = history
    ? Object.entries(history.countByYear)
        .filter(([y]) => y !== "unknown")
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([year, count]) => ({ year, count }))
    : [];
  const significantEvents = history ? history.events.filter((e) => e.mag >= 4).slice(0, 10) : [];
  const isExplorer = isExplorerMode(appMode);
  const words = history ? describeQuakeHistory(history) : null;
  const units = unitsFor({ lat, lng });
  const reach = formatDistance(500, units);

  return (
    <WorkspaceCardShell
      eyebrow="Seismic history"
      title="Earthquake history"
      loading={loading}
      loadingTitle="Fetching earthquake history..."
      loadingDescription={`Asking USGS for the last 5 years of earthquakes within ${reach}.`}
      error={!loading && (error || !history) ? (error ?? "USGS ComCat did not return a valid response for this location.") : null}
    >
      {history && words ? (
        <>
        {history.maxMag !== null && (
          <div
            className="inline-flex rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.18em] text-[var(--foreground)]"
            style={{
              borderColor: `${magColor(history.maxMag)}40`,
              backgroundColor: `${magColor(history.maxMag)}18`,
            }}
          >
            Max M{history.maxMag.toFixed(1)} · {words.events} in {words.years}
          </div>
        )}

        {history.maxMag === null && (
          <div className="inline-flex rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-3 py-1.5 text-xs uppercase tracking-[0.18em] text-[var(--foreground)]">
            No significant events · {history.yearsSearched}-year window
          </div>
        )}

        {isExplorer && history.totalCount > 0 && history.maxMag !== null && (
          <p className="text-sm leading-6 text-[var(--muted-foreground)]">
            This area has seen{" "}
            <span className="text-[var(--foreground)]">{words.earthquakes}</span> of
            magnitude 2.5 or more within {reach} in the last {words.window}. The biggest was{" "}
            <span className="text-[var(--foreground)]">M{history.maxMag.toFixed(1)}</span>.
          </p>
        )}

        {onMarkersChange && history.totalCount > 0 && (
          <button
            type="button"
            onClick={handleGlobeToggle}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              globeMarkersOn
                ? "border-[color:var(--accent-strong)] bg-[var(--accent-soft)] text-[var(--accent-foreground)]"
                : "border-[color:var(--border-soft)] bg-[var(--surface-raised)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${globeMarkersOn ? "bg-[var(--accent)]" : "bg-[var(--muted-foreground)]"}`} />
            {globeMarkersOn ? "Epicenters on globe" : "Show epicenters on globe"}
            {history.events.length < history.totalCount ? ` (${history.events.length} biggest)` : ""}
          </button>
        )}

        {yearData.length > 0 && (
          <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
            <div className="eyebrow mb-3">Events per year (M2.5+)</div>
            <SafeResponsiveContainer className="h-40">
              <BarChart data={yearData}>
                <XAxis dataKey="year" stroke="#6b7d93" tick={{ fontSize: 11 }} />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  contentStyle={{
                    background: "#081221",
                    border: "1px solid rgba(0,229,255,0.18)",
                    borderRadius: 16,
                  }}
                  formatter={(value) => [`${value}`, "Earthquakes"]}
                />
                <Bar dataKey="count" name="Earthquakes" radius={[4, 4, 0, 0]}>
                  {yearData.map((entry, i) => (
                    <Cell key={`cell-${i}`} fill={barColor(entry.count)} />
                  ))}
                </Bar>
              </BarChart>
            </SafeResponsiveContainer>
            {history.capped ? (
              <p className="mt-2 text-xs leading-5 text-[var(--muted-foreground)]">
                USGS lists more than this for the area. The bars count only the{" "}
                {history.totalCount.toLocaleString("en-US")} biggest.
              </p>
            ) : null}
          </div>
        )}

        {significantEvents.length > 0 && (
          <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4">
            <div className="eyebrow mb-3">M4+ significant events</div>
            <div className="space-y-2">
              {significantEvents.map((event, i) => (
                <div key={i} className="flex items-start gap-3">
                  <span
                    className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold"
                    style={{
                      backgroundColor: `${magColor(event.mag)}22`,
                      color: magColor(event.mag),
                    }}
                  >
                    M{event.mag.toFixed(1)}
                  </span>
                  <div className="min-w-0 text-sm leading-5">
                    <div className="truncate text-[var(--foreground)]" title={event.place}>{event.place}</div>
                    <div className="text-[var(--muted-foreground)]">
                      {describeQuakeEvent(event, units, !isExplorer)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {history.totalCount === 0 && (
          <StatePanel
            tone="partial"
            eyebrow="Activity level"
            title="No significant earthquakes recorded nearby"
            description={`No M2.5+ earthquakes were found within ${reach} of this location in the past ${words.window}.`}
            compact
          />
        )}
        </>
      ) : null}
    </WorkspaceCardShell>
  );
}
