import { WorkspaceCardShell } from "@/components/Explore/WorkspaceCardShell";
import { TrustSummaryPanel } from "@/components/Source/TrustSummaryPanel";
import { StatePanel } from "@/components/Status/StatePanel";
import { describeHeatSpots, HEAT_SPOT_NOTE } from "@/lib/fire-detections";
import { formatDistance, unitsFor, type UnitSystem } from "@/lib/units";
import { summarizeSourceTrust } from "@/lib/source-trust";
import { describeWeatherRisk } from "@/lib/weather-watch";
import { GeodataResult, GdacsAlertSummary } from "@/types";

interface HazardCardProps {
  geodata: GeodataResult | null;
}

function HazardMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="min-w-0 rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
      <div className="eyebrow break-words">{label}</div>
      <div className="mt-3 break-words text-lg font-semibold leading-tight text-[var(--foreground)]">
        {value}
      </div>
      <div className="mt-2 break-words text-sm leading-6 text-[var(--muted-foreground)]">
        {detail}
      </div>
    </div>
  );
}

function formatAlertDistance(summary: GdacsAlertSummary | null, units: UnitSystem) {
  if (!summary) {
    return "No current alert distance could be calculated.";
  }

  if (summary.totalCurrentAlerts === 0) {
    return "GDACS has no active alerts anywhere right now.";
  }

  const nearestDistanceKm = summary.nearestAlert?.distanceKm ?? null;

  return nearestDistanceKm !== null
    ? `The closest one to this spot is ${formatDistance(nearestDistanceKm, units)} away.`
    : "A current alert was found, but GDACS gave no position for it, so the distance is unknown.";
}

export function HazardCard({ geodata }: HazardCardProps) {
  const hazards = geodata?.hazards;
  const units = unitsFor(geodata?.coordinates);
  const weatherRisk = describeWeatherRisk(geodata);
  const gdacsAlerts = geodata?.hazardAlerts;
  const hazardSources = geodata
    ? [geodata.sources.hazards, geodata.sources.hazardAlerts, geodata.sources.hazardFire, geodata.sources.climate, geodata.sources.weatherAlerts]
    : [];
  const heatSpots = hazards ? describeHeatSpots(hazards, units === "us" ? "mi" : "km") : null;
  const trustSummary = summarizeSourceTrust(hazardSources, "Hazards");

  return (
    <WorkspaceCardShell eyebrow="Hazards" title="Risk snapshot">
        <div className="@container">
          <div className="grid gap-3 @md:grid-cols-2 @2xl:grid-cols-3">
            <HazardMetric
              label="Seismic activity"
              value={
                hazards?.earthquakeCount30d === null || hazards?.earthquakeCount30d === undefined
                  ? "Unavailable"
                  : `${hazards.earthquakeCount30d} events`
              }
              detail={`Strongest ${
                hazards?.strongestEarthquakeMagnitude30d === null ||
                hazards?.strongestEarthquakeMagnitude30d === undefined
                  ? "magnitude unavailable"
                  : `M${hazards.strongestEarthquakeMagnitude30d.toFixed(1)}`
              }; nearest ${
                hazards?.nearestEarthquakeKm === null || hazards?.nearestEarthquakeKm === undefined
                  ? "distance unavailable"
                  : `${formatDistance(hazards.nearestEarthquakeKm, units)} away`
              }.`}
            />
            <HazardMetric
              label="Fire heat spots"
              value={heatSpots?.value ?? "Unavailable"}
              detail={
                heatSpots
                  ? `${heatSpots.detail}${heatSpots.count > 0 ? ` ${HEAT_SPOT_NOTE}` : ""}`
                  : "Couldn't check NASA's fire satellites just now."
              }
            />
            <HazardMetric
              label="Weather and alerts"
              value={weatherRisk.value}
              detail={weatherRisk.detail}
            />
          </div>
        </div>

        <div className="@container rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
          <div className="eyebrow">Disasters worldwide</div>
          {gdacsAlerts ? (
            <>
              <div className="mt-3 text-lg font-semibold text-[var(--foreground)]">
                {gdacsAlerts.elevatedCurrentAlerts > 0
                  ? `GDACS currently reports ${gdacsAlerts.totalCurrentAlerts} active alerts worldwide, including ${gdacsAlerts.elevatedCurrentAlerts} Orange or Red events.`
                  : gdacsAlerts.totalCurrentAlerts > 0
                    ? `GDACS currently reports ${gdacsAlerts.totalCurrentAlerts} active lower-priority alerts worldwide and no Orange or Red escalation.`
                    : "GDACS returned no current active alerts in the latest feed."}
              </div>
              <div className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                {formatAlertDistance(gdacsAlerts, units)}
              </div>

              <div className="mt-4 grid gap-3 @md:grid-cols-2 @2xl:grid-cols-3">
                <HazardMetric
                  label="Active worldwide"
                  value={`${gdacsAlerts.totalCurrentAlerts}`}
                  detail="Current GDACS alerts that are still marked active in the live feed."
                />
                <HazardMetric
                  label="Orange or Red worldwide"
                  value={`${gdacsAlerts.elevatedCurrentAlerts}`}
                  detail="Anywhere in the world, not near this spot in particular."
                />
                <HazardMetric
                  label="Highest level worldwide"
                  value={
                    gdacsAlerts.redCurrentAlerts > 0
                      ? "Red present"
                      : gdacsAlerts.orangeCurrentAlerts > 0
                        ? "Orange present"
                        : "No escalation"
                  }
                  detail="Highest active GDACS alert level found in the current feed."
                />
              </div>

              {gdacsAlerts.featuredAlerts.length ? (
                <div className="mt-4 grid gap-2">
                  {gdacsAlerts.featuredAlerts.map((alert) => (
                    <div
                      key={`${alert.eventId}-${alert.episodeId}`}
                      className="rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4"
                    >
                      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-semibold leading-snug text-[var(--foreground)]">
                            {alert.alertLevel} {alert.eventLabel}
                          </div>
                          <div className="mt-1 break-words text-sm text-[var(--muted-foreground)]">
                            {alert.country}
                            {alert.distanceKm !== null ? `, ${formatDistance(alert.distanceKm, units)} away` : ""}
                          </div>
                        </div>
                        <div className="shrink-0 text-xs uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                          GDACS
                        </div>
                      </div>
                      <div className="mt-2 break-words text-sm leading-6 text-[var(--muted-foreground)]">
                        {alert.description}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <StatePanel
              tone={
                geodata
                  ? geodata.sources.hazardAlerts.status === "unavailable"
                    ? "unavailable"
                    : "partial"
                  : "unavailable"
              }
              eyebrow="GDACS feed"
              title="Global disaster alerts are not available right now"
              description={
                geodata?.sources.hazardAlerts.note ??
                "GeoSight could not retrieve the GDACS global alert feed for this location, so the current alert picture stays empty instead of being inferred."
              }
              compact
            />
          )}
        </div>

        <div className="rounded-[1.5rem] border border-[color:var(--warning-border)] bg-[var(--warning-soft)] p-4 text-sm leading-6 text-[var(--warning-foreground)]">
          This is a first look from live sources, not a full risk study. Don&apos;t decide on your
          safety from this card alone. Check FEMA flood maps where they cover the place, and local
          emergency services.
        </div>

        {geodata?.sources.hazardFire.note ? (
          <div className="rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3 text-sm leading-6 text-[var(--muted-foreground)]">
            {geodata.sources.hazardFire.note}
          </div>
        ) : null}

        {geodata?.sources.hazardAlerts.note ? (
          <div className="rounded-[1.25rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-3 text-sm leading-6 text-[var(--muted-foreground)]">
            {geodata.sources.hazardAlerts.note}
          </div>
        ) : null}

        <TrustSummaryPanel
          summary={trustSummary}
          sources={hazardSources}
          note="Earthquakes, fire detections, and global disaster alerts are live feeds. Weather shows National Weather Service alerts first (US only), then storms, extreme temperatures and strong wind in the forecast."
        />
    </WorkspaceCardShell>
  );
}
