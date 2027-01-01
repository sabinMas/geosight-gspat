import { TrustSummaryPanel } from "@/components/Source/TrustSummaryPanel";
import { StatePanel } from "@/components/Status/StatePanel";
import { FEMA_GAP_TEXT, femaFloodCheck, floodLevel, type FloodLevel } from "@/lib/flood-risk";
import { summarizeSourceTrust } from "@/lib/source-trust";
import { WorkspaceCardShell } from "./WorkspaceCardShell";
import { GeodataResult } from "@/types";

interface FloodRiskCardProps {
  geodata: GeodataResult | null;
}

const NEUTRAL_TONE = "border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--foreground)]";

const LEVEL_BADGE: Record<FloodLevel, { label: string; tone: string }> = {
  high: {
    label: "High",
    tone: "border-[color:var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-foreground)]",
  },
  moderate: {
    label: "Moderate",
    tone: "border-[color:var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-foreground)]",
  },
  low: {
    label: "Low",
    tone: "border-[color:var(--success-border)] bg-[var(--success-soft)] text-[var(--foreground)]",
  },
  undetermined: { label: "Not worked out by FEMA", tone: NEUTRAL_TONE },
};

function getGloFASTone(label: string | null | undefined) {
  switch (label) {
    case "Major": return "border-[color:var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-foreground)]";
    case "Significant": return "border-[color:var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-foreground)]";
    case "Moderate": return "border-[color:var(--accent-strong)] bg-[var(--accent-soft)] text-[var(--foreground)]";
    // A small river flow is not a low flood risk, so it never turns green.
    default: return NEUTRAL_TONE;
  }
}

export function FloodRiskCard({ geodata }: FloodRiskCardProps) {
  if (!geodata) {
    return (
      <WorkspaceCardShell eyebrow="Floodplain due diligence" title="Flood risk" loading={true} />
    );
  }

  const trustSummary = summarizeSourceTrust([geodata.sources.floodZone], "Flood screening");
  const flood = geodata.floodZone;
  const isGloFAS = flood?.source === "glofas";
  const check = femaFloodCheck(geodata);
  const gap = check === "unmapped" || check === "failed" ? check : null;
  const level = floodLevel(flood);

  return (
    <WorkspaceCardShell eyebrow="Floodplain due diligence" title="Flood risk">
      {gap ? (
        <StatePanel
          tone="partial"
          eyebrow="Flood zone"
          title={FEMA_GAP_TEXT[gap]}
          description={
            gap === "unmapped"
              ? "FEMA hasn't mapped this spot, which doesn't mean it can't flood. Ask the local floodplain office."
              : "FEMA's map server didn't give an answer just now, so this spot could still be in a flood zone. Try again later, or look it up at FEMA's Flood Map Service Center."
          }
          compact
        />
      ) : null}
      {isGloFAS ? (
        <>
          {gap ? null : (
            <div className={`inline-flex rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.18em] ${getGloFASTone(flood?.dischargeRiskLabel)}`}>
              River discharge: {flood?.dischargeRiskLabel ?? "unknown"}
            </div>
          )}

          <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
            <div className="eyebrow">River discharge context</div>
            <div className="mt-3 text-lg font-semibold text-[var(--foreground)]">
              {flood?.peakDischargeCms != null
                ? `${flood.peakDischargeCms.toFixed(0)} m³/s peak (7-day forecast)`
                : "No discharge data"}
            </div>
            <div className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
              GloFAS ensemble model forecast from Open-Meteo. This reflects river channel
              discharge. It is not a flood zone and doesn&apos;t say whether this spot floods.
              Readings near zero indicate no modelled river channel at this point.
            </div>
          </div>

          <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4 text-xs leading-6 text-[var(--muted-foreground)]">
            <span className="font-medium text-[var(--foreground)]">Scale: </span>
            Low &lt;50 · Moderate 50–500 · Significant 500–2,000 · Major &gt;2,000 m³/s
          </div>
        </>
      ) : gap ? null : (
        <>
          {level ? (
            <div className={`inline-flex rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.18em] ${LEVEL_BADGE[level].tone}`}>
              Flood risk: {LEVEL_BADGE[level].label}
            </div>
          ) : null}

          {flood ? (
            <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
              <div className="eyebrow">Plain-language summary</div>
              <div className="mt-3 text-lg font-semibold text-[var(--foreground)]">
                {flood.label}
              </div>
              <div className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                GeoSight summarizes the mapped FEMA designation into a simple risk badge first, then keeps the zone code below for technical review.
              </div>
            </div>
          ) : (
            <StatePanel
              tone="partial"
              eyebrow="Flood mapping"
              title="No flood map for this spot"
              description={geodata.sources.floodZone.note ?? "FEMA flood maps only cover the US, and no river forecast came back here."}
              compact
            />
          )}

          {flood?.isSpecialFloodHazard ? (
            <div className="rounded-[1.5rem] border border-[color:var(--danger-border)] bg-[var(--danger-soft)] p-4 text-sm leading-6 text-[var(--danger-foreground)]">
              This point intersects a mapped Special Flood Hazard Area. Treat it as a material siting
              constraint and confirm local floodplain requirements before moving forward.
            </div>
          ) : null}

          {flood?.isSpecialFloodHazard && flood.baseFloodElevationFt != null ? (
            <div className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-soft)] p-4">
              <div className="eyebrow">Nearest Base Flood Elevation line</div>
              <div className="mt-3 text-2xl font-semibold text-[var(--foreground)]">
                {flood.baseFloodElevationFt.toFixed(1)} ft
              </div>
              <div className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
                From the closest line on FEMA&apos;s map, within about 500 m. The level at this exact spot can
                be different, so check FEMA&apos;s map before you build.
              </div>
            </div>
          ) : null}

          <details className="rounded-[1.5rem] border border-[color:var(--border-soft)] bg-[var(--surface-raised)] p-4">
            <summary className="cursor-pointer text-sm font-semibold text-[var(--foreground)]">
              Technical details
            </summary>
            <div className="mt-3">
              <div className="eyebrow">Mapped FEMA zone</div>
              <div className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
                {flood?.floodZone ?? "--"}
              </div>
            </div>
          </details>
        </>
      )}

      <TrustSummaryPanel
        summary={trustSummary}
        sources={[geodata.sources.floodZone]}
        note={
          isGloFAS
            ? "GloFAS (Global Flood Awareness System) provides 7-day ensemble river-discharge forecasts at ~10 km resolution via Open-Meteo. This is not a FEMA or regulatory flood-zone designation."
            : "This card reflects FEMA's mapped floodplain layer. It does not replace local floodplain review, insurance diligence, or engineering-grade stormwater analysis."
        }
      />
    </WorkspaceCardShell>
  );
}
