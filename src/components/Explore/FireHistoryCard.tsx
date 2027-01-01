"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, Cell, Tooltip, XAxis } from "recharts";
import { WorkspaceCardShell } from "@/components/Explore/WorkspaceCardShell";
import { StatePanel } from "@/components/Status/StatePanel";
import { SafeResponsiveContainer } from "@/components/ui/safe-responsive-container";
import { isExplorerMode } from "@/lib/app-mode";
import { AppMode, FireHistorySummary, GeodataResult } from "@/types";

interface FireHistoryCardProps {
  geodata: GeodataResult | null;
  lat: number;
  lng: number;
  appMode?: AppMode;
}

function intensityColor(acres: number, max: number): string {
  if (max === 0) return "#6b7d93";
  const ratio = acres / max;
  if (ratio > 0.7) return "#ef4444";
  if (ratio > 0.4) return "#f97316";
  if (ratio > 0.1) return "#eab308";
  return "#38bdf8";
}

const formatAcres = (acres: number) => `${acres.toLocaleString("en-US")} ${acres === 1 ? "acre" : "acres"}`;

export function FireHistoryCard({ geodata, lat, lng, appMode = "pro" }: FireHistoryCardProps) {
  const [history, setHistory] = useState<FireHistorySummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only whether a brief is loaded matters here. It changes every few minutes as alerts refresh.
  const hasBrief = Boolean(geodata);

  useEffect(() => {
    if (!hasBrief || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

    setLoading(true);
    setError(null);
    setHistory(null);

    const controller = new AbortController();

    fetch(`/api/fire-history?lat=${lat}&lng=${lng}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load fire history.");
        return res.json() as Promise<FireHistorySummary>;
      })
      .then((data) => {
        setHistory(data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError("Wildfire history unavailable for this location.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [hasBrief, lat, lng]);

  if (!geodata) {
    return (
      <WorkspaceCardShell eyebrow="Fire history" title="Wildfire history" loading={true} />
    );
  }

  const maxAcres = history ? Math.max(...history.byYear.map((y) => y.acres ?? 0), 1) : 1;
  const isExplorer = isExplorerMode(appMode);
  const covered = history !== null && history.status !== "not_covered";
  const missingYears = history?.unavailableYears ?? [];

  return (
    <WorkspaceCardShell
      eyebrow="Fire history"
      title="Wildfire history"
      loading={loading}
      loadingTitle="Fetching wildfire history..."
      loadingDescription="GeoSight is looking up mapped wildfires near this location."
      error={!loading && (error || !history) ? (error ?? "The fire map service did not return a valid response for this location.") : null}
    >
      {history && !covered ? (
        <StatePanel
          tone="unavailable"
          eyebrow="Fire history"
          title="No past fire maps for this area"
          description="GeoSight has past wildfire maps for the United States only, so it can't say whether this area has burned."
          compact
        />
      ) : null}

      {history && covered ? (
        <>
          {history.hotYears.length > 0 ? (
            <div className="inline-flex rounded-full border border-[color:var(--warning-border)] bg-[var(--warning-soft)] px-3 py-1.5 text-xs uppercase tracking-[0.18em] text-[var(--warning-foreground)]">
              High fire years: {history.hotYears.join(", ")}
            </div>
          ) : null}

          {missingYears.length > 0 ? (
            <p className="text-xs leading-5 text-[var(--muted-foreground)]">
              The fire maps for {missingYears.join(", ")} didn&apos;t load, so those years are left
              blank. That doesn&apos;t mean they were free of fires.
            </p>
          ) : null}

          {history.totalFires > 0 ? (
            <>
              {isExplorer ? (
                <p className="text-sm leading-6 text-[var(--muted-foreground)]">
                  <span className="text-[var(--foreground)]">
                    {history.totalFires} mapped {history.totalFires === 1 ? "wildfire" : "wildfires"}
                  </span>{" "}
                  came within {history.radiusMiles} miles from {history.firstYear} to {history.lastYear}.
                </p>
              ) : null}

              <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
                <div className="eyebrow mb-3">Acres burned by year</div>
                <SafeResponsiveContainer className="h-40">
                  <BarChart data={history.byYear}>
                    <XAxis dataKey="year" stroke="#6b7d93" tick={{ fontSize: 11 }} />
                    <Tooltip
                      cursor={{ fill: "rgba(255,255,255,0.04)" }}
                      contentStyle={{
                        background: "#081221",
                        border: "1px solid rgba(0,229,255,0.18)",
                        borderRadius: 16,
                      }}
                      formatter={(value) => [formatAcres(Number(value)), "Burned"]}
                    />
                    <Bar dataKey="acres" name="Acres burned" radius={[4, 4, 0, 0]}>
                      {history.byYear.map((entry) => (
                        <Cell key={entry.year} fill={intensityColor(entry.acres ?? 0, maxAcres)} />
                      ))}
                    </Bar>
                  </BarChart>
                </SafeResponsiveContainer>
              </div>

              <div className="space-y-2">
                <div className="eyebrow">Largest nearby fires</div>
                {history.largestFires.map((fire) => (
                  <div
                    key={`${fire.year}-${fire.name}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-[var(--foreground)]">
                      {fire.name}, {fire.year}
                    </span>
                    <span className="text-[var(--muted-foreground)]">{formatAcres(fire.acres)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <StatePanel
              tone="partial"
              eyebrow="Fire maps"
              title="No mapped wildfires nearby"
              description={
                missingYears.length > 0
                  ? `None are on the US fire maps within ${history.radiusMiles} miles for the years that loaded.`
                  : `None are on the US fire maps within ${history.radiusMiles} miles from ${history.firstYear} to ${history.lastYear}.`
              }
              compact
            />
          )}

          {!isExplorer && history.totalFires > 0 ? (
            <details className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4">
              <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
                Year-by-year breakdown
              </summary>
              <div className="mt-3 space-y-2">
                {history.byYear.map((y) => (
                  <div key={y.year} className="flex items-center justify-between text-sm">
                    <span className="text-[var(--foreground)]">
                      {y.year}
                      {y.year === history.lastYear ? " so far" : ""}
                    </span>
                    <span className="text-[var(--muted-foreground)]">
                      {y.fireCount === null || y.acres === null
                        ? "Didn't load"
                        : y.fireCount === 0
                          ? "None mapped"
                          : `${y.fireCount} ${y.fireCount === 1 ? "fire" : "fires"} · ${formatAcres(y.acres)}`}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <p className="text-xs leading-5 text-[var(--muted-foreground)]">
            From National Interagency Fire Center maps of US wildfires of {history.minAcres} acres or
            more. Acres count the whole fire, including parts farther away. Small fires, and some on
            private land, are often never mapped.
          </p>
        </>
      ) : null}
    </WorkspaceCardShell>
  );
}
