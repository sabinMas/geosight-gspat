"use client";

import { useEffect, useState } from "react";
import type { Coordinates, GeodataResult } from "@/types";
import { OldFeaturesBox } from "@/components/Mobile/OldFeaturesBox";
import { describeAlertLine } from "@/lib/alert-wording";
import { describeSavedAge } from "@/lib/offline-briefs";
import { formatResolution } from "@/lib/lidar-terrain";
import { describeHeatSpots } from "@/lib/fire-detections";
import { cn } from "@/lib/utils";
import { BRIEF_TABS, defaultBriefTab, type BriefTab } from "@/lib/brief-tabs";
import { describeLandStatus, type LandCheck, type LandUse } from "@/lib/land-status";
import { describeDaylight } from "@/lib/daylight";
import { useSaddles, type SaddleCheck } from "@/hooks/useSaddles";
import type { Saddle } from "@/lib/saddles";
import { useViewshed, type ViewCheck } from "@/hooks/useViewshed";
import type { Viewshed } from "@/lib/viewshed";
import { spotFormats } from "@/lib/spot-formats";
import { buildGpx, gpxFilename, spotLink, spotShareText } from "@/lib/gpx";
import { downloadTextFile } from "@/lib/export";
import { describeBriefOffset } from "@/lib/way-back";

interface FieldBriefProps {
  geodata: GeodataResult | null;
  loading: boolean;
  savedBriefAt: number | null;
  fieldAccessFailed?: boolean;
  landCheck?: LandCheck;
  lensId?: string | null;
  /** The pin itself. The brief's own coordinates are rounded, and a saved brief can be for another spot. */
  spot?: Coordinates | null;
  /** The place name, for sharing the spot and naming its GPX waypoint. */
  spotName?: string | null;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function fahrenheit(celsius: number | null | undefined): string | null {
  return typeof celsius === "number" ? `${Math.round((celsius * 9) / 5 + 32)}°F` : null;
}

function feet(meters: number | null | undefined): string {
  return typeof meters === "number" ? `${Math.round(meters * 3.28084).toLocaleString()} ft` : "";
}

function feetOrNull(meters: number | null | undefined): string | null {
  return typeof meters === "number" ? feet(meters) : null;
}

function mph(kph: number | null | undefined): string | null {
  return typeof kph === "number" ? `${Math.round(kph * 0.621371)} mph` : null;
}

/** Why a reading is missing, in plain words, from the brief's own source notes. */
export function missingReason(
  geodata: GeodataResult,
  source: "climate" | "elevation" | "hazardFire",
  saved: boolean,
): string {
  if (saved) return "Not saved with this brief.";
  const status = geodata.sources?.[source]?.status;
  if (source === "climate") {
    return status === "unavailable" || !status
      ? "The weather services didn't answer just now."
      : "No current reading here.";
  }
  if (source === "elevation") return "USGS elevation didn't answer just now.";
  return status === "unavailable" || !status ? "NASA's fire feed didn't answer just now." : "Not checked here.";
}

function compass(degrees: number | null | undefined): string {
  if (typeof degrees !== "number" || Number.isNaN(degrees)) return "";
  return COMPASS[Math.round(((degrees % 360) / 45)) % 8];
}

function titleCase(value: string): string {
  return value.toLowerCase().replace(/\b([a-z])/g, (letter) => letter.toUpperCase());
}

function terrainSourceLabel(terrain: GeodataResult["terrainDerivatives"]) {
  if (terrain?.source === "usgs_3dep_lidar") {
    const resolution = terrain.resolutionM ? `${formatResolution(terrain.resolutionM)} ` : "";
    return `${resolution}LiDAR${terrain.surveyYear ? ` (${terrain.surveyYear})` : ""}`;
  }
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

/** Server-side nearest road and water, used when the phone's own lookup fails. */
export function serverAccessRows(
  geodata: GeodataResult,
  show: Array<"road" | "trail" | "water" | "trailheads">,
): Array<[string, string]> {
  const describe = (item: { name: string; distanceKm: number | null } | null | undefined, fallbackKind: string) => {
    if (!item || typeof item.distanceKm !== "number" || !item.name) return null;
    // The server falls back to an OSM tag value ("turning_circle") when a feature has no name.
    const tagLike = /^[a-z_]+$/.test(item.name);
    const kind = tagLike ? item.name.replace(/_/g, " ") : fallbackKind;
    return accessLine({ name: tagLike ? null : item.name, kind, distanceKm: item.distanceKm }, 0);
  };
  const rows: Array<[string, string]> = [];
  const road = show.includes("road") ? describe(geodata.nearestRoad, "road") : null;
  const water = show.includes("water") ? describe(geodata.nearestWaterBody, "water") : null;
  if (road) rows.push(["Road", road]);
  if (water) rows.push(["Water", water]);
  return rows;
}

/**
 * One number in the brief. When the number is missing, `missing` says why in
 * plain words instead of showing an empty dash.
 */
function Stat({
  label,
  value,
  detail,
  missing,
  wrapDetail = false,
}: {
  label: string;
  value: string | null;
  detail?: string;
  missing?: string;
  /** Show the whole detail instead of cutting it to one line. */
  wrapDetail?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
        {label}
      </div>
      {value !== null ? (
        <>
          <div className="text-lg font-semibold leading-tight text-[var(--foreground)] tabular-nums">
            {value}
          </div>
          {detail ? (
            <div className={cn("text-xs text-[var(--muted-foreground)]", wrapDetail ? "leading-4" : "truncate")}>{detail}</div>
          ) : null}
        </>
      ) : (
        <>
          <div className="text-sm font-medium leading-tight text-[var(--muted-foreground)]">Not available</div>
          <div className="text-xs leading-4 text-[var(--muted-foreground)]">{missing ?? "No reading for this spot."}</div>
        </>
      )}
    </div>
  );
}

function AccessBox({
  geodata,
  show,
  failed,
  saved,
}: {
  geodata: GeodataResult;
  show: Array<"road" | "trail" | "water" | "trailheads">;
  failed: boolean;
  saved: boolean;
}) {
  const access = geodata.fieldAccess;
  if (!access) {
    // The phone couldn't reach OpenStreetMap, but the server's lookup may still
    // have the nearest road and water. Trails only come from the phone's lookup.
    const fallback = failed && !saved ? serverAccessRows(geodata, show) : [];
    if (fallback.length > 0) {
      return (
        <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
          <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">Getting in</div>
          <dl className="mt-1 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 text-sm text-[var(--foreground)]">
            {fallback.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-[var(--muted-foreground)]">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
            From a wider OpenStreetMap search. Trails couldn&apos;t be checked from this phone just now. Mapped is not
            the same as open to the public.
          </div>
        </div>
      );
    }
    return (
      <p className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--muted-foreground)]">
        {saved
          ? "Roads, trails and water weren't saved with this brief."
          : failed
            ? "Couldn't reach OpenStreetMap for roads, trails and water just now."
            : "Looking up nearby roads, trails and water…"}
      </p>
    );
  }
  const rows: Array<[string, string]> = [];
  if (show.includes("road")) rows.push(["Road", accessLine(access.nearestRoad, access.searchRadiusM)]);
  if (show.includes("trail")) rows.push(["Trail", accessLine(access.nearestTrail, access.searchRadiusM)]);
  if (show.includes("water")) rows.push(["Water", accessLine(access.nearestWater, access.searchRadiusM)]);
  if (show.includes("trailheads")) {
    rows.push(["Trailheads", `${access.trailheadCount} within ${miles(access.trailheadRadiusM / 1000)}`]);
  }
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">Getting in</div>
      <dl className="mt-1 grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 text-sm text-[var(--foreground)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-[var(--muted-foreground)]">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
        Straight-line distances from OpenStreetMap. Mapped is not the same as open to the public.
      </div>
    </div>
  );
}

function Forecast({ geodata, saved }: { geodata: GeodataResult; saved: boolean }) {
  const forecast = geodata.weatherForecast ?? [];
  const nextDays = forecast.slice(1, 4);
  const daylight = describeDaylight(forecast[0]);
  if (nextDays.length === 0 && !daylight) {
    return (
      <p className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2 text-sm text-[var(--muted-foreground)]">
        {saved
          ? "The forecast wasn't saved with this brief."
          : "The forecast isn't available right now. The weather services didn't answer, so check a forecast before you go."}
      </p>
    );
  }
  const fromNws = geodata.sources?.climate?.provider?.startsWith("National Weather Service") ?? false;
  return (
    <div className="space-y-2">
      {nextDays.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 text-center">
          {nextDays.map((day) => (
            <div key={day.date} className="rounded-2xl bg-[var(--surface-soft)] px-2 py-2">
              <div className="text-xs font-semibold text-[var(--foreground)]">{day.dayLabel}</div>
              <div className="text-sm tabular-nums text-[var(--foreground)]">
                {fahrenheit(day.highTempC) ?? "–"} / {fahrenheit(day.lowTempC) ?? "–"}
              </div>
              <div className="truncate text-[11px] text-[var(--muted-foreground)]">
                {[day.conditionLabel, typeof day.precipitationProbability === "number" && day.precipitationProbability >= 10 ? `${day.precipitationProbability}%` : null]
                  .filter(Boolean)
                  .join(", ")}
              </div>
              {typeof day.windSpeedKph === "number" ? (
                <div className="text-[11px] text-[var(--muted-foreground)]">Wind to {mph(day.windSpeedKph)}</div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {daylight ? (
        <p className="text-sm text-[var(--foreground)]">
          <span className="text-[var(--muted-foreground)]">Today at the spot: </span>
          {daylight}
        </p>
      ) : null}
      {fromNws ? (
        <p className="text-[11px] leading-4 text-[var(--muted-foreground)]">
          Forecast from the National Weather Service, because Open-Meteo didn&apos;t answer.
        </p>
      ) : null}
    </div>
  );
}

/** What PAD-US maps under the spot. Never says the land is legal to use. */
function LandBox({ geodata, check, use = "hunt" }: { geodata: GeodataResult; check: LandCheck; use?: LandUse }) {
  const status = geodata.landStatus;
  const outside = check === "outside";
  const rulesNote = use === "hunt" ? " and the state's hunting rules" : "";
  // Older saved briefs can hold an empty PAD-US answer for a spot abroad, so "outside" wins.
  if (!status || outside) {
    const reason = outside
      ? "Land status comes from PAD-US, which covers the US only."
      : check === "failed"
        ? "Couldn't reach PAD-US just now."
        : check === "checking"
          ? "Checking PAD-US for land status…"
          : "Land status wasn't saved with this brief.";
    return (
      <p className="text-sm text-[var(--muted-foreground)]">
        {reason}{" "}
        {outside
          ? "Check local maps and rules for who owns it before you go."
          : use === "hunt"
            ? "Confirm the ground is mapped as public and read the state's hunting rules before you go."
            : "Check signs on the ground for who owns it before you go."}
      </p>
    );
  }
  const { headline, detail } = describeLandStatus(status, use, geodata.coordinates);
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <p className="text-sm font-semibold text-[var(--foreground)]">{headline}</p>
      {detail ? <p className="text-sm text-[var(--muted-foreground)]">{detail}</p> : null}
      <p className="mt-1 text-[11px] leading-4 text-[var(--muted-foreground)]">
        {status.source}. Boundaries can be off by tens of meters, so check signs on the ground{rulesNote} before you go.
      </p>
    </div>
  );
}

/** Low passes in nearby ridges, from bare-earth elevation. */
function SaddleBox({ check, saddles }: { check: SaddleCheck; saddles: Saddle[] }) {
  if (check === "idle") return null;
  const status =
    check === "checking"
      ? "Looking for saddles in the ridges nearby…"
      : check === "offline"
        ? "Saddles need signal to look up."
        : check === "outside"
          ? "Saddles come from USGS 3DEP elevation, which covers the US only."
          : check === "failed"
            ? "Couldn't read the elevation data for saddles just now."
            : saddles.length === 0
              ? "No clear saddles within about half a mile."
              : null;
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">Saddles nearby</div>
      {status ? (
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{status}</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm text-[var(--foreground)]">
          {saddles.map((saddle) => (
            <li key={`${saddle.eastM},${saddle.northM}`}>
              {saddle.distanceM < 60 ? "Right at your spot" : `${miles(saddle.distanceM / 1000)} ${compass(saddle.bearingDeg)}`}
              <span className="text-[var(--muted-foreground)]">
                {" "}· {feet(saddle.elevationM)}, ridge rises {feet(saddle.riseM)}+ on each side
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-[11px] leading-4 text-[var(--muted-foreground)]">
        Low passes in a ridge, where animals and people often cross. Straight-line, from USGS 3DEP bare-earth elevation. A
        terrain shape, not a sighting.
      </p>
    </div>
  );
}

/** What you can see from the spot on bare ground, worked out when asked. */
function ViewBox({ check, view, onRun }: { check: ViewCheck; view: Viewshed | null; onRun: () => void }) {
  const status =
    check === "checking"
      ? "Working out the view from here…"
      : check === "offline"
        ? "The view check needs signal."
        : check === "outside"
          ? "The view check uses USGS 3DEP elevation, which covers the US only."
          : check === "failed"
            ? "Couldn't read the elevation data for the view just now."
            : null;
  const open = view?.sectors.filter((s) => s.reachesEdge).map((s) => s.sector) ?? [];
  const blocked = view?.sectors.filter((s) => s.farthestM < 150) ?? [];
  return (
    <div className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">View from here</div>
      {check === "idle" ? (
        <button
          type="button"
          onClick={onRun}
          className="mt-1 min-h-11 w-full rounded-full border border-[color:var(--border-soft)] text-sm font-medium text-[var(--foreground)]"
        >
          What can I see from here?
        </button>
      ) : status ? (
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{status}</p>
      ) : view ? (
        <ul className="mt-1 space-y-1 text-sm text-[var(--foreground)]">
          <li>
            About {Math.round(view.visibleShare * 100)}% of the ground within {miles(view.radiusM / 1000)} is in sight.
          </li>
          {open.length > 0 ? (
            <li>
              {open.length === 8 ? "Open in every direction" : `Open to the ${open.join(", ")}`}
              <span className="text-[var(--muted-foreground)]">, out to {miles(view.radiusM / 1000)} or more</span>
            </li>
          ) : null}
          {blocked.length > 0 ? (
            <li>
              Blocked close by to the {blocked.map((s) => s.sector).join(", ")}
              <span className="text-[var(--muted-foreground)]">, within {feet(Math.max(...blocked.map((s) => s.farthestM)))}</span>
            </li>
          ) : null}
        </ul>
      ) : null}
      <p className="mt-1 text-[11px] leading-4 text-[var(--muted-foreground)]">
        From USGS 3DEP bare-earth elevation at eye height. Trees and buildings aren&apos;t in this data, so the real view
        is often smaller.
      </p>
    </div>
  );
}

/** The spot's coordinates in the formats a GPS unit or paper map takes, each easy to copy. */
function SpotBox({
  spot,
  elevationM,
  spotName = null,
}: {
  spot: Coordinates;
  elevationM: number | null;
  spotName?: string | null;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const formats = spotFormats(spot);
  // "My location" means nothing to the person receiving the spot.
  const trimmedName = spotName?.trim() || null;
  const name = trimmedName && trimmedName !== "My location" ? trimmedName : null;

  const note = (message: string) => {
    setShareNote(message);
    window.setTimeout(() => setShareNote((current) => (current === message ? null : current)), 2500);
  };

  const shareSpot = async () => {
    const url = spotLink(window.location.origin, spot, name);
    const text = spotShareText(spot, name);
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: name ?? "GeoSight spot", text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text}\n${url}`);
      note("Link copied");
    } catch (error) {
      // Closing the share sheet is not an error worth showing.
      if (error instanceof DOMException && error.name === "AbortError") return;
      note("Couldn't share from this browser");
    }
  };

  const saveWaypoint = async () => {
    const waypointName = name ?? spotShareText(spot);
    const gpx = buildGpx(
      [
        {
          ...spot,
          name: waypointName,
          elevationM,
          description: "Saved from GeoSight",
        },
      ],
      waypointName,
    );
    const filename = gpxFilename(waypointName);
    try {
      // On phones, hand the file to the share sheet so it can go straight into a map app.
      if (typeof File === "function" && typeof navigator.canShare === "function") {
        const file = new File([gpx], filename, { type: "application/gpx+xml" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: waypointName });
          return;
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    downloadTextFile(gpx, filename, "application/gpx+xml");
    note("Waypoint saved as GPX");
  };

  const copy = (label: string, value: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(value).then(
      () => {
        setCopied(label);
        window.setTimeout(() => setCopied((current) => (current === label ? null : current)), 2000);
      },
      () => undefined,
    );
  };
  return (
    <details className="rounded-2xl bg-[var(--surface-soft)] px-3 py-2">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium text-[var(--foreground)]">
        Coordinates for your GPS
      </summary>
      <ul className="space-y-1 pb-1">
        {formats.map((format) => (
          <li key={format.label} className="flex items-center justify-between gap-2 text-sm">
            <span>
              <span className="text-[var(--muted-foreground)]">{format.label} </span>
              <span className="font-mono text-[var(--foreground)]">{format.value}</span>
            </span>
            <button
              type="button"
              onClick={() => copy(format.label, format.value)}
              aria-label={`Copy ${format.label}`}
              className="min-h-11 shrink-0 rounded-full px-3 text-xs font-medium text-[var(--accent)]"
            >
              {copied === format.label ? "Copied" : "Copy"}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2 pb-1 pt-1">
        <button
          type="button"
          onClick={() => void shareSpot()}
          className="min-h-11 flex-1 rounded-full border border-[color:var(--border-soft)] px-3 text-sm font-medium text-[var(--foreground)]"
        >
          Share spot
        </button>
        <button
          type="button"
          onClick={() => void saveWaypoint()}
          className="min-h-11 flex-1 rounded-full border border-[color:var(--border-soft)] px-3 text-sm font-medium text-[var(--foreground)]"
        >
          GPX waypoint
        </button>
      </div>
      {shareNote ? (
        <p role="status" className="pb-1 text-xs text-[var(--accent)]">
          {shareNote}
        </p>
      ) : null}
      <p className="text-[11px] leading-4 text-[var(--muted-foreground)]">
        WGS 84. UTM and MGRS to the nearest meter. GPX opens in Gaia, onX, CalTopo and Garmin apps.
      </p>
    </details>
  );
}

/** The few facts someone standing at the spot needs, sized for a phone. */
export function FieldBrief({
  geodata,
  loading,
  savedBriefAt,
  fieldAccessFailed = false,
  landCheck = "unknown",
  lensId = null,
  spot = null,
  spotName = null,
}: FieldBriefProps) {
  const [tab, setTab] = useState<BriefTab>(() => defaultBriefTab(lensId));
  useEffect(() => {
    setTab(defaultBriefTab(lensId));
  }, [lensId]);
  const pin = geodata ? (spot ?? geodata.coordinates) : null;
  const saddleState = useSaddles(pin, tab === "hunt");
  const viewState = useViewshed(pin);

  if (!geodata || !pin) {
    return (
      <p className="text-sm text-[var(--muted-foreground)]">
        {loading ? "Loading the brief for this spot…" : "Drop a pin or use your location to see the brief."}
      </p>
    );
  }

  const today = geodata.weatherForecast?.[0];
  const terrain = geodata.terrainDerivatives;
  const alertLine = describeAlertLine(geodata);
  const heatSpots = geodata.hazards ? describeHeatSpots(geodata.hazards, "mi") : null;
  const gauge = geodata.streamGauges?.[0];
  const saved = savedBriefAt !== null;
  const elsewhere = describeBriefOffset(geodata.coordinates, pin);
  const nowStat = (
    <Stat
      label="Now"
      value={fahrenheit(geodata.climate?.currentTempC)}
      detail={[today?.conditionLabel, mph(geodata.climate?.windSpeedKph)].filter(Boolean).join(", ") || undefined}
      missing={missingReason(geodata, "climate", saved)}
    />
  );
  const elevationStat = (
    <Stat
      label="Elevation"
      value={feetOrNull(geodata.elevationMeters)}
      missing={missingReason(geodata, "elevation", saved)}
    />
  );
  const slopeStat = (
    <Stat
      label="Slope"
      value={typeof terrain?.slopeDegrees === "number" ? `${Math.round(terrain.slopeDegrees)}°` : null}
      missing={saved ? "Not saved with this brief." : "The terrain data didn't load for this spot."}
      detail={[
        terrain?.aspectDegrees != null ? `Faces ${compass(terrain.aspectDegrees)}` : null,
        terrainSourceLabel(terrain),
      ]
        .filter(Boolean)
        .join(" · ") || undefined}
    />
  );
  const firesStat = (
    <Stat
      label="Fires nearby"
      value={heatSpots?.value ?? null}
      detail={heatSpots ? `${heatSpots.detail}${heatSpots.count > 0 ? " Not always a fire." : ""}` : undefined}
      wrapDetail
      missing={missingReason(geodata, "hazardFire", saved)}
    />
  );
  const gaugeLine = gauge ? (
    <p className="text-sm text-[var(--foreground)]">
      Nearest stream gauge: {titleCase(gauge.siteName)} ({miles(gauge.distanceKm)} away)
      {typeof gauge.dischargeCfs === "number" ? `, flowing ${Math.round(gauge.dischargeCfs).toLocaleString()} cfs.` : "."}
    </p>
  ) : null;

  return (
    <div className="space-y-3">
      {elsewhere ? (
        <p
          role="status"
          className="rounded-2xl border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-[var(--foreground)]"
        >
          <span className="font-semibold">{elsewhere}</span> Elevation, slope, weather and land status are for that
          spot. The GPS coordinates, Share and GPX use your pin.
        </p>
      ) : null}

      {alertLine?.kind === "active" ? (
        <div role="status" className="rounded-2xl border border-amber-400/50 bg-amber-400/10 px-3 py-2 text-sm text-[var(--foreground)]">
          <span className="font-semibold">{alertLine.event}</span> {alertLine.timing}.
          {alertLine.others ? <div>{alertLine.others}</div> : null}
          <div className="text-xs text-[var(--muted-foreground)]">{alertLine.checked}</div>
        </div>
      ) : alertLine ? (
        <p
          role="status"
          className={cn(
            "text-sm text-[var(--muted-foreground)]",
            alertLine.kind === "unchecked" && "rounded-2xl border border-[color:var(--border-soft)] px-3 py-2",
          )}
        >
          {alertLine.text}
        </p>
      ) : null}

      <div role="tablist" aria-label="Brief view" className="grid grid-cols-3 gap-1 rounded-full bg-[var(--surface-soft)] p-1">
        {BRIEF_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`brief-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="brief-tabpanel"
            onClick={() => setTab(item.id)}
            className={cn(
              "min-h-11 rounded-full text-sm font-medium transition",
              tab === item.id
                ? "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[var(--shadow-soft)]"
                : "text-[var(--muted-foreground)]",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="brief-tabpanel" aria-labelledby={`brief-tab-${tab}`} className="space-y-3">
        {tab === "discover" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {elevationStat}
              {slopeStat}
              {nowStat}
              {firesStat}
            </div>
            <ViewBox check={viewState.check} view={viewState.view} onRun={viewState.run} />
            <OldFeaturesBox coords={pin} />
            {gaugeLine}
            <p className="text-sm text-[var(--muted-foreground)]">
              Shapes on the LiDAR layers are terrain features, not confirmed sites. Look, don&apos;t dig.
            </p>
          </>
        ) : null}

        {tab === "trail" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {nowStat}
              {elevationStat}
            </div>
            <Forecast geodata={geodata} saved={saved} />
            <AccessBox geodata={geodata} failed={fieldAccessFailed} saved={saved} show={["trail", "trailheads", "road", "water"]} />
            <LandBox geodata={geodata} check={landCheck} use="trail" />
            {heatSpots && heatSpots.count > 0 ? firesStat : null}
          </>
        ) : null}

        {tab === "hunt" ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              {nowStat}
              {slopeStat}
            </div>
            <AccessBox geodata={geodata} failed={fieldAccessFailed} saved={saved} show={["road", "water", "trail"]} />
            <SaddleBox check={saddleState.check} saddles={saddleState.saddles} />
            <Forecast geodata={geodata} saved={saved} />
            <LandBox geodata={geodata} check={landCheck} />
          </>
        ) : null}
      </div>

      <SpotBox
        spot={pin}
        // Another spot's elevation doesn't belong in this pin's waypoint.
        elevationM={elsewhere ? null : geodata.elevationMeters}
        spotName={spotName}
      />

      <p className="text-[11px] leading-4 text-[var(--muted-foreground)]">
        {savedBriefAt
          ? `Saved on this phone ${describeSavedAge(savedBriefAt)}. It will refresh when you have signal. `
          : "Live data while you have signal, and saved on this phone for when you don't. "}
        Not for navigation.
      </p>
    </div>
  );
}
