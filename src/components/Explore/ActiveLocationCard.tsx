"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { CapabilityLauncher } from "@/components/Analysis/CapabilityLauncher";
import { SourceInfoButton } from "@/components/Source/SourceInfoButton";
import { SourceInlineSummary } from "@/components/Source/SourceInlineSummary";
import { SourceStatusBadge } from "@/components/Source/SourceStatusBadge";
import { StateBadge, StatePanel } from "@/components/Status/StatePanel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { describeAlertLine } from "@/lib/alert-wording";
import { buildAnalysisOverview } from "@/lib/analysis-summary";
import { formatDistance, formatHeight, formatTemp, formatWind, unitsFor } from "@/lib/units";
import {
  inferSourceRegistryContextFromGeodata,
  summarizeRegistryContext,
} from "@/lib/source-registry";
import { describeBriefOffset } from "@/lib/way-back";
import {
  AnalysisCapability,
  AnalysisCapabilityId,
  AnalysisCapabilityResult,
  DataSourceMeta,
  GeodataResult,
  MissionProfile,
  SiteScore,
} from "@/types";

interface ActiveLocationCardProps {
  geodata: GeodataResult | null;
  loading: boolean;
  error: string | null;
  locationName: string;
  lat: number;
  lng: number;
  profile: MissionProfile;
  siteScore?: SiteScore | null;
  /** When the brief on show was saved on this device, if it isn't a fresh one. */
  savedBriefAt?: number | null;
  onSaveSite: () => void;
  onOpenSources: () => void;
  showCompareCta?: boolean;
  onOpenCompare?: () => void;
  analysisCapabilities?: AnalysisCapability[];
  capabilityAnalysisLoading?: boolean;
  capabilityAnalysisError?: string | null;
  capabilityAnalysisResult?: AnalysisCapabilityResult | null;
  onRunCapabilityAnalysis?: (analysisId: AnalysisCapabilityId) => void;
  onClearCapabilityAnalysis?: () => void;
}

interface LocationSignalCardProps {
  label: string;
  value: string;
  detail: string;
  source?: DataSourceMeta;
  unavailable?: boolean;
  className?: string;
}

function LocationSignalCard({
  label,
  value,
  detail,
  source,
  unavailable = false,
  className,
}: LocationSignalCardProps) {
  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4 shadow-[var(--shadow-soft)] ${className ?? ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-xs font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
          {label}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {source ? <SourceStatusBadge source={source} /> : null}
          {source ? <SourceInfoButton source={source} title={`${label} source`} /> : null}
        </div>
      </div>
      <div className="mt-3 min-w-0 truncate text-2xl font-semibold leading-none tracking-tight text-[var(--foreground)]">
        {value}
      </div>
      <div
        className={`mt-2 truncate text-sm ${unavailable ? "text-[var(--warning-foreground)]" : "text-[var(--muted-foreground)]"}`}
        title={detail}
      >
        {detail}
      </div>
      {source ? (
        <div
          className="mt-1 truncate text-xs text-[var(--muted-foreground)]"
          title={source.provider}
        >
          {source.provider}
        </div>
      ) : null}
    </div>
  );
}

export function ActiveLocationCard({
  geodata,
  loading,
  error,
  locationName,
  lat,
  lng,
  profile,
  siteScore = null,
  savedBriefAt = null,
  onSaveSite,
  onOpenSources,
  showCompareCta = false,
  onOpenCompare,
  analysisCapabilities = [],
  capabilityAnalysisLoading = false,
  capabilityAnalysisError = null,
  capabilityAnalysisResult = null,
  onRunCapabilityAnalysis,
  onClearCapabilityAnalysis,
}: ActiveLocationCardProps) {
  const [showUnavailableSignals, setShowUnavailableSignals] = useState(false);
  const [dataGapsOpen, setDataGapsOpen] = useState(false);
  const sourceHighlights = geodata
    ? [
        geodata.sources.infrastructure,
        geodata.sources.climate,
        geodata.sources.demographics,
      ]
    : [];
  const briefOffset = geodata ? describeBriefOffset(geodata.coordinates, { lat, lng }) : null;
  const units = unitsFor({ lat, lng });
  const registryContext = inferSourceRegistryContextFromGeodata(geodata);
  const coverageLabel = summarizeRegistryContext(registryContext);
  const overview = buildAnalysisOverview({
    geodata,
    score: siteScore,
    profile,
    locationName,
    loading,
    error,
    saved: savedBriefAt !== null,
  });
  const showingSaved = savedBriefAt !== null || Boolean(error?.toLowerCase().includes("cached"));
  const alertLine = geodata ? describeAlertLine(geodata) : null;
  const coverageNotes = geodata
    ? [geodata.sources.demographics.confidence]
    : [];
  const locationSignals = useMemo(
    () => [
      {
        id: "elevation",
        label: "Elevation",
        value:
          geodata?.elevationMeters === null || geodata?.elevationMeters === undefined
            ? "--"
            : formatHeight(geodata.elevationMeters, units),
        detail: "Height of the ground at the spot",
        source: geodata?.sources.elevation,
        unavailable: geodata?.elevationMeters === null || geodata?.elevationMeters === undefined,
      },
      {
        id: "weather",
        label: "Weather now",
        value:
          geodata?.climate.currentTempC === null ||
          geodata?.climate.currentTempC === undefined
            ? "--"
            : formatTemp(geodata.climate.currentTempC, units),
        detail:
          typeof geodata?.climate.windSpeedKph === "number"
            ? `Wind ${formatWind(geodata.climate.windSpeedKph, units)}`
            : "Wind unknown",
        source: geodata?.sources.climate,
        unavailable:
          geodata?.climate.currentTempC === null || geodata?.climate.currentTempC === undefined,
      },
      {
        id: "air-quality",
        label: "Air quality",
        value:
          geodata?.climate.airQualityIndex === null ||
          geodata?.climate.airQualityIndex === undefined
            ? "AQI --"
            : `AQI ${geodata.climate.airQualityIndex}`,
        // This number is the area model's, even when a station reading also loaded.
        detail: "Open-Meteo estimate for the area",
        source: geodata?.sources.climate,
        unavailable:
          geodata?.climate.airQualityIndex === null ||
          geodata?.climate.airQualityIndex === undefined,
      },
      {
        id: "water",
        label: "Nearest water",
        value:
          geodata?.nearestWaterBody.distanceKm === null ||
          geodata?.nearestWaterBody.distanceKm === undefined
            ? "--"
            : formatDistance(geodata.nearestWaterBody.distanceKm, units),
        detail: geodata?.nearestWaterBody.name ?? "No water mapped here",
        source: geodata?.sources.infrastructure,
        unavailable:
          geodata?.nearestWaterBody.distanceKm === null ||
          geodata?.nearestWaterBody.distanceKm === undefined,
      },
    ],
    [geodata, units],
  );
  const visibleSignals = locationSignals.filter((signal) => !signal.unavailable);
  const unavailableSignals = locationSignals.filter((signal) => signal.unavailable);
  const signalsToRender =
    visibleSignals.length > 0 ? visibleSignals : showUnavailableSignals ? unavailableSignals : [];
  const primarySignalCards = signalsToRender.slice(0, 4);
  const [elevationSignal, weatherSignal, airQualitySignal, fourthSignal] = primarySignalCards;

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle>{locationName}</CardTitle>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="shrink-0 whitespace-nowrap rounded-full"
            onClick={onSaveSite}
            disabled={!geodata || !siteScore}
            title={!geodata || !siteScore ? "You can save this place once its data has loaded" : undefined}
          >
            Save site
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {error && showingSaved ? (
          <StatePanel tone="cached" eyebrow="This spot" title="Showing saved readings" description={error} compact />
        ) : null}
        {/* "No alerts" isn't said here, to keep the card short. It's in Risk snapshot. */}
        {alertLine?.kind === "active" ? (
          <div
            role="status"
            className="rounded-xl border border-[color:var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-sm leading-6 text-[var(--warning-foreground)]"
          >
            <span className="font-semibold">{alertLine.event}</span> {alertLine.timing}.
            {alertLine.others ? <div>{alertLine.others}</div> : null}
            <div className="text-xs">{alertLine.checked}</div>
          </div>
        ) : alertLine?.kind === "unchecked" ? (
          <p role="status" className="text-sm leading-6 text-[var(--muted-foreground)]">
            {alertLine.text}
          </p>
        ) : null}
        <div className="font-mono text-xs text-[var(--muted-foreground)]">
          {lat.toFixed(4)}, {lng.toFixed(4)}
        </div>
        {briefOffset ? (
          <p role="status" className="text-sm text-[var(--warning-foreground)]">
            {briefOffset} The readings below are for that spot.
          </p>
        ) : null}

        <div className="space-y-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <StateBadge tone={overview.tone} />
              <span className="rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-3 py-1 text-xs text-[var(--foreground-soft)] cursor-default pointer-events-none select-none">
                {overview.confidenceLabel}
              </span>
              <span className="rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-3 py-1 text-xs text-[var(--foreground-soft)] cursor-default pointer-events-none select-none">
                {coverageLabel}
              </span>
            </div>
            {geodata?.nearestWaterBody.name && geodata.nearestWaterBody.distanceKm !== null && geodata.nearestWaterBody.distanceKm !== undefined ? (
              <p className="text-sm font-semibold text-[var(--foreground)]">
                Nearest water: {geodata.nearestWaterBody.name}, {formatDistance(geodata.nearestWaterBody.distanceKm, units)} away.
              </p>
            ) : null}
            <p className="max-w-4xl text-sm leading-7 text-[var(--foreground-soft)]">
              {overview.summary}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className={`overflow-hidden rounded-[1.25rem] border p-4 ${overview.strengths.length > 0 ? "border-[color:var(--success-border)] bg-[var(--success-soft)]" : "border-[color:var(--border-soft)] bg-[var(--surface-soft)]"}`}>
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                What helps most
              </div>
              <div className="mt-2 space-y-3 text-sm leading-6 text-[var(--foreground)]">
                {overview.strengths.length > 0 ? (
                  overview.strengths.slice(0, 2).map((item) => {
                    const dotIdx = item.indexOf(" · ");
                    const main = dotIdx >= 0 ? item.slice(0, dotIdx) : item;
                    const tag = dotIdx >= 0 ? item.slice(dotIdx + 3) : null;
                    return (
                      <div key={item} className="min-w-0">
                        <span className="line-clamp-2">{main}</span>
                        {tag ? <span className="block truncate text-xs text-[var(--muted-foreground)]">· {tag}</span> : null}
                      </div>
                    );
                  })
                ) : (
                  <div className="text-[var(--muted-foreground)]">Shows here once the readings are in.</div>
                )}
              </div>
            </div>
            <div className={`overflow-hidden rounded-[1.25rem] border p-4 ${overview.watchouts.length > 0 ? "border-[color:var(--warning-border)] bg-[var(--warning-soft)]" : "border-[color:var(--border-soft)] bg-[var(--surface-soft)]"}`}>
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                What holds it back
              </div>
              <div className="mt-2 space-y-3 text-sm leading-6 text-[var(--foreground)]">
                {overview.watchouts.length > 0 ? (
                  overview.watchouts.slice(0, 2).map((item) => {
                    const dotIdx = item.indexOf(" · ");
                    const main = dotIdx >= 0 ? item.slice(0, dotIdx) : item;
                    const tag = dotIdx >= 0 ? item.slice(dotIdx + 3) : null;
                    return (
                      <div key={item} className="min-w-0">
                        <span className="line-clamp-2">{main}</span>
                        {tag ? <span className="block truncate text-xs text-[var(--muted-foreground)]">· {tag}</span> : null}
                      </div>
                    );
                  })
                ) : (
                  <div className="text-[var(--muted-foreground)]">Shows here once the readings are in.</div>
                )}
              </div>
            </div>
            <div className="col-span-2 overflow-hidden rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4">
              <div className="text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                How sure this is
              </div>
              <div className="mt-2 space-y-3 text-sm leading-6 text-[var(--foreground-soft)]">
                {overview.trustNotes.slice(0, 2).map((item) => (
                  <div key={item} className="line-clamp-2">{item}</div>
                ))}
              </div>
            </div>
          </div>

          {overview.dataGaps.length > 0 ? (
            <div className="mt-3 rounded-[1.25rem] border border-[color:var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left"
                aria-expanded={dataGapsOpen}
                aria-controls="data-gaps-list"
                onClick={() => setDataGapsOpen((v) => !v)}
              >
                <span className="text-sm text-[var(--warning-foreground)]">
                  ⚠ {overview.dataGaps.length} thing{overview.dataGaps.length === 1 ? "" : "s"} couldn&apos;t be checked
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[var(--warning-foreground)] transition-transform duration-200 ${dataGapsOpen ? "rotate-180" : ""}`}
                />
              </button>
              {dataGapsOpen ? (
                <div id="data-gaps-list" className="mt-3 space-y-1">
                  {overview.dataGaps.map((item) => (
                    <div
                      key={item}
                      className="text-xs italic text-[var(--muted-foreground)]"
                      title="The source gave no answer. That doesn't mean the risk is low."
                    >
                      {item}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="grid min-h-0 gap-3 md:grid-cols-2">
          {elevationSignal ? (
            <LocationSignalCard
              key={elevationSignal.id}
              label={elevationSignal.label}
              value={elevationSignal.value}
              detail={elevationSignal.detail}
              source={elevationSignal.source}
              unavailable={elevationSignal.unavailable}
              className="min-h-[132px]"
            />
          ) : null}
          {weatherSignal ? (
            <LocationSignalCard
              key={weatherSignal.id}
              label={weatherSignal.label}
              value={weatherSignal.value}
              detail={weatherSignal.detail}
              source={weatherSignal.source}
              unavailable={weatherSignal.unavailable}
              className="min-h-[132px]"
            />
          ) : null}
          {airQualitySignal ? (
            <LocationSignalCard
              key={airQualitySignal.id}
              label={airQualitySignal.label}
              value={airQualitySignal.value}
              detail={airQualitySignal.detail}
              source={airQualitySignal.source}
              unavailable={airQualitySignal.unavailable}
              className={fourthSignal ? "min-h-[108px]" : "min-h-[108px] md:col-span-2"}
            />
          ) : null}
          {fourthSignal ? (
            <LocationSignalCard
              key={fourthSignal.id}
              label={fourthSignal.label}
              value={fourthSignal.value}
              detail={fourthSignal.detail}
              source={fourthSignal.source}
              unavailable={fourthSignal.unavailable}
              className="min-h-[108px]"
            />
          ) : null}
        </div>

        {unavailableSignals.length > 0 ? (
          <div className="space-y-3">
            <StatePanel
              tone="partial"
              eyebrow="Missing readings"
              title={`${unavailableSignals.length} reading${unavailableSignals.length === 1 ? "" : "s"} didn't come back`}
              description="They are listed so you can tell a real reading from a gap."
              compact
            />
            <button
              type="button"
              className="rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 py-2 text-sm text-[var(--foreground)] transition hover:bg-[var(--surface-raised)]"
              onClick={() => setShowUnavailableSignals((current) => !current)}
            >
              {showUnavailableSignals ? "Hide them" : "Show them"}
            </button>
            {showUnavailableSignals ? (
              <div className="grid gap-3 md:grid-cols-2">
                {unavailableSignals.map((signal) => (
                  <LocationSignalCard
                    key={signal.id}
                    label={signal.label}
                    value={signal.value}
                    detail={signal.detail}
                    source={signal.source}
                    unavailable
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {sourceHighlights.length > 0 || geodata ? (
          <div className="space-y-3 rounded-xl border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
                  Where this comes from
                </span>
                <span className="rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-3 py-1 text-xs text-[var(--foreground-soft)]">
                  {coverageLabel}
                </span>
                {sourceHighlights.map((source) => (
                  <SourceStatusBadge key={source.id} source={source} />
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-full"
                onClick={onOpenSources}
              >
                See all sources
              </Button>
            </div>
            <div className="flex flex-col divide-y divide-[color:var(--border-soft)]">
              {sourceHighlights.map((source) => (
                <SourceInlineSummary
                  key={`inline-${source.id}`}
                  source={source}
                  compact
                  className="rounded-none border-0 py-3 first:pt-0 last:pb-0"
                />
              ))}
            </div>
          </div>
        ) : null}

        {loading ? (
          <StatePanel
            tone="loading"
            eyebrow="This spot"
            title="Getting the latest readings"
            description="Some sources haven't answered yet."
            compact
          />
        ) : null}
        {error && !showingSaved ? (
          <StatePanel tone="error" eyebrow="This spot" title="Couldn't get live data" description={error} compact />
        ) : null}

        {showCompareCta && onOpenCompare ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-sm text-[var(--warning-foreground)]">
            <span>You have enough saved places to compare them side by side.</span>
            <Button
              type="button"
              size="sm"
              variant="amber"
              className="rounded-full"
              onClick={onOpenCompare}
            >
              Compare them
            </Button>
          </div>
        ) : null}

        {onRunCapabilityAnalysis && onClearCapabilityAnalysis ? (
          <CapabilityLauncher
            capabilities={analysisCapabilities}
            loading={capabilityAnalysisLoading}
            error={capabilityAnalysisError}
            result={capabilityAnalysisResult}
            geodata={geodata}
            onRun={onRunCapabilityAnalysis}
            onClear={onClearCapabilityAnalysis}
          />
        ) : null}

        {coverageNotes.length > 0 ? (
          <div className="space-y-1 text-xs leading-5 text-[var(--muted-foreground)]">
            {coverageNotes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
