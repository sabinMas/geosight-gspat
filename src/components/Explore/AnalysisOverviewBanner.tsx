"use client";

import { AlertTriangle, ArrowRight, Info, ShieldCheck } from "lucide-react";
import { StateBadge } from "@/components/Status/StatePanel";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { buildAnalysisOverview, describeStandIn } from "@/lib/analysis-summary";
import { describeScoreBasis } from "@/lib/scoring";
import { GeodataResult, MissionProfile, SiteScore } from "@/types";

interface AnalysisOverviewBannerProps {
  geodata: GeodataResult | null;
  score: SiteScore | null;
  profile: MissionProfile;
  locationName: string;
  loading: boolean;
  error: string | null;
  /** The brief is a copy saved on this device, not a fresh answer. */
  saved?: boolean;
  onOpenFactorBreakdown: () => void;
  onOpenSources: () => void;
  compact?: boolean;
  lensLabel?: string;
}

export function AnalysisOverviewBanner({
  geodata,
  score,
  profile,
  locationName,
  loading,
  error,
  saved = false,
  onOpenFactorBreakdown,
  onOpenSources,
  compact,
  lensLabel,
}: AnalysisOverviewBannerProps) {
  const displayLabel = lensLabel ?? profile.name;
  const overview = buildAnalysisOverview({
    geodata,
    score,
    profile,
    locationName,
    loading,
    error,
    saved,
  });

  if (compact) {
    const scoreValue = score && score.total !== null && !loading ? Math.round(score.total) : null;
    const basis = describeScoreBasis(score);
    const coverageTooltip = `${overview.confidenceLabel}. See where the readings come from.`;
    return (
      <div
        className="flex min-w-0 items-center gap-2"
        role="region"
        aria-label="This spot in short"
        aria-live="polite"
      >
        {scoreValue !== null ? (
          <span className="shrink-0 whitespace-nowrap rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--foreground)] cursor-default pointer-events-none select-none">
            {scoreValue}/100 · {displayLabel}
            {basis ? <span className="font-normal text-[var(--muted-foreground)]"> · {basis}</span> : null}
          </span>
        ) : (
          <StateBadge tone={overview.tone} className="shrink-0 whitespace-nowrap" />
        )}
        <span className="min-w-0 truncate text-sm font-semibold text-[var(--foreground)]">
          {loading ? "Getting the readings…" : locationName || "Pick a place"}
        </span>
        {scoreValue !== null ? (
          <button
            type="button"
            onClick={onOpenSources}
            title={coverageTooltip}
            aria-label={coverageTooltip}
            className="shrink-0 rounded-full p-1 text-[var(--muted-foreground)] transition hover:bg-[var(--surface-soft)] hover:text-[var(--foreground)]"
          >
            {overview.tone === "ready" ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
          </button>
        ) : null}
        {!loading && overview.summary ? (
          <span className="hidden min-w-0 truncate text-xs text-[var(--muted-foreground)] xl:block">
            {overview.summary}
          </span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button type="button" size="sm" variant="secondary" className="rounded-full" onClick={onOpenFactorBreakdown}>
            Why score
            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="sm" variant="secondary" className="rounded-full" onClick={onOpenSources} aria-label="Where this comes from" title="Where this comes from">
            <ShieldCheck className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Card className="overflow-hidden" role="region" aria-label="This spot in short" aria-live="polite">
      <CardHeader className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-3">
            <div className="eyebrow">This spot</div>
            <div className="flex flex-wrap items-center gap-2">
              <StateBadge tone={overview.tone} />
              <span
                className="max-w-[14rem] truncate whitespace-nowrap rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-3 py-1 text-xs text-[var(--foreground-soft)] cursor-default pointer-events-none select-none"
                title={displayLabel}
              >
                {displayLabel}
              </span>
              <span
                className="max-w-[14rem] truncate whitespace-nowrap text-xs italic text-[var(--muted-foreground)] cursor-default pointer-events-none select-none"
                title={overview.confidenceLabel}
              >
                {overview.confidenceLabel}
              </span>
            </div>
            <CardTitle className="text-xl sm:text-2xl">
              {locationName}
            </CardTitle>
            <p className="max-w-4xl text-sm leading-7 text-[var(--foreground-soft)]">
              {overview.summary}
            </p>
            <div className="flex flex-wrap gap-2">
              {overview.proxyWeight >= 0.3 ? (
                <div className="flex items-center gap-2 rounded-full border border-[color:var(--warning-border)] bg-[var(--warning-soft)] px-3 py-1.5 text-xs text-[var(--warning-foreground)]">
                  <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {describeStandIn(overview.proxyWeight)}
                </div>
              ) : null}
              {overview.dataGaps.length > 0 ? (
                <div className="flex items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-3 py-1.5 text-xs text-[var(--muted-foreground)]">
                  <Info aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {overview.dataGaps.length} thing{overview.dataGaps.length === 1 ? "" : "s"} couldn&apos;t be checked.
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="rounded-full"
              onClick={onOpenFactorBreakdown}
            >
              Why this score
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="rounded-full"
              onClick={onOpenSources}
            >
              <ShieldCheck className="mr-2 h-4 w-4" />
              Where this comes from
            </Button>
          </div>
        </div>
      </CardHeader>
    </Card>
  );
}
