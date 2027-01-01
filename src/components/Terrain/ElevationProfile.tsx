"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { estimateRegionSpanKm } from "@/lib/geospatial";
import { ExternalRequestTimeoutError, fetchWithTimeout } from "@/lib/network";
import { SafeResponsiveContainer } from "@/components/ui/safe-responsive-container";
import { Area, AreaChart, Tooltip, XAxis, YAxis } from "recharts";
import { Coordinates, ElevationProfilePoint, ElevationProfileSummary, RegionSelection } from "@/types";

const FEET_PER_M = 3.28084;
const MILES_PER_KM = 0.621371;

function feetAndMeters(meters: number | null | undefined): string {
  if (typeof meters !== "number") return "--";
  return `${Math.round(meters * FEET_PER_M).toLocaleString("en-US")} ft (${Math.round(meters).toLocaleString("en-US")} m)`;
}

function milesAndKm(km: number | null | undefined): string {
  return typeof km === "number" ? `${(km * MILES_PER_KM).toFixed(1)} mi (${km.toFixed(1)} km)` : "--";
}

/** What the line is, where its numbers came from, and what it can't show. */
export function describeProfile(
  profile: ElevationProfilePoint[],
  summary: ElevationProfileSummary | null,
  sources: string[],
): string | null {
  if (!summary || profile.length < 2 || sources.length === 0) return null;
  return (
    `A straight line from west to east through the spot, from ${profile.length} samples ` +
    `${milesAndKm(summary.lengthKm / (profile.length - 1))} apart. Hills between samples don't show, so the real climb can be more. ` +
    `Elevation from ${sources.join(" and ")}.`
  );
}

interface ElevationProfileProps {
  center: Coordinates;
  region: RegionSelection;
  locationName: string;
}

export function ElevationProfile({
  center,
  region,
  locationName,
}: ElevationProfileProps) {
  const [mounted, setMounted] = useState(false);
  const [profile, setProfile] = useState<ElevationProfilePoint[]>([]);
  const [summary, setSummary] = useState<ElevationProfileSummary | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const run = async () => {
      setLoading(true);
      setError(null);

      try {
        const lengthKm = estimateRegionSpanKm(region.bbox);
        const params = new URLSearchParams({
          lat: String(center.lat),
          lng: String(center.lng),
          lengthKm: String(lengthKm),
          samples: "11",
        });
        const response = await fetchWithTimeout(
          `/api/elevation?${params.toString()}`,
          {
            signal: controller.signal,
          },
          12_000,
        );
        const payload = (await response.json()) as {
          profile?: ElevationProfilePoint[];
          summary?: ElevationProfileSummary;
          sources?: string[];
          note?: string;
        };

        if (!response.ok) {
          throw new Error(payload.note ?? "Unable to load elevation profile.");
        }

        setProfile(payload.profile ?? []);
        setSummary(payload.summary ?? null);
        setSources(payload.sources ?? []);
        setError(payload.note ?? null);
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }

        setProfile([]);
        setSummary(null);
        setSources([]);
        setError(
          err instanceof ExternalRequestTimeoutError
            ? "Elevation sampling timed out. Try zooming in or retrying in a moment."
            : err instanceof Error
              ? err.message
              : "Unable to load elevation profile.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => controller.abort();
  }, [center.lat, center.lng, region.bbox]);

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>Elevation cross-section</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-6 text-[var(--foreground-soft)]">
          {describeProfile(profile, summary, sources) ?? `A straight line from west to east through ${locationName}.`}
        </p>

        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3">
            <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">Length</div>
            <div className="mt-2 text-sm font-semibold leading-6 text-[var(--foreground)]">
              {milesAndKm(summary?.lengthKm)}
            </div>
          </div>
          <div className="rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3">
            <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">Lowest</div>
            <div className="mt-2 text-sm font-semibold leading-6 text-[var(--foreground)]">
              {feetAndMeters(summary?.minElevation)}
            </div>
          </div>
          <div className="rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3">
            <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">Highest</div>
            <div className="mt-2 text-sm font-semibold leading-6 text-[var(--foreground)]">
              {feetAndMeters(summary?.maxElevation)}
            </div>
          </div>
          <div className="rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3">
            <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
              Up and down between samples
            </div>
            <div className="mt-2 text-sm font-semibold leading-6 text-[var(--foreground)]">
              Up {feetAndMeters(summary?.elevationGain)}
              <br />
              Down {feetAndMeters(summary?.elevationLoss)}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-[color:var(--accent-strong)] bg-[var(--accent-soft)] p-4 text-sm text-[var(--foreground)]">
            Loading elevation samples...
          </div>
        ) : null}

        {error ? (
          <div className="rounded-2xl border border-[color:var(--warning-border)] bg-[var(--warning-soft)] p-4 text-sm text-[var(--foreground)]">
            {error}
          </div>
        ) : null}

        <div className="h-[260px]">
          {mounted && profile.length ? (
            <SafeResponsiveContainer className="h-full">
              <AreaChart data={profile}>
                <defs>
                  <linearGradient id="elevationFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#00e5ff" stopOpacity={0.75} />
                    <stop offset="100%" stopColor="#00e5ff" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="distanceKm"
                  type="number"
                  domain={[0, "dataMax"]}
                  tickFormatter={(km: number) => `${(km * MILES_PER_KM).toFixed(1)} mi`}
                  stroke="#6b7d93"
                />
                <YAxis
                  width={70}
                  domain={["auto", "auto"]}
                  tickFormatter={(meters: number) => `${Math.round(meters * FEET_PER_M).toLocaleString("en-US")} ft`}
                  stroke="#6b7d93"
                />
                <Tooltip
                  labelFormatter={(km) => `${milesAndKm(Number(km))} from the west end`}
                  formatter={(meters) => [feetAndMeters(Number(meters)), "Elevation"]}
                  contentStyle={{
                    background: "#081221",
                    border: "1px solid rgba(0,229,255,0.18)",
                    borderRadius: 16,
                  }}
                />
                <Area type="monotone" dataKey="elevation" stroke="var(--accent-text)" fill="url(#elevationFill)" />
              </AreaChart>
            </SafeResponsiveContainer>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
