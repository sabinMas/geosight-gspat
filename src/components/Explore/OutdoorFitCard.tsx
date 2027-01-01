import { WorkspaceCardShell } from "@/components/Explore/WorkspaceCardShell";
import { buildOutdoorFit, type FitSignal } from "@/lib/outdoor-fit";
import type { GeodataResult } from "@/types";

interface OutdoorFitCardProps {
  geodata: GeodataResult | null;
}

function toneClasses(tone: FitSignal["tone"]) {
  if (tone === "positive") {
    return "border-[color:var(--accent-strong)] bg-[var(--accent-soft)] text-[var(--accent-foreground)]";
  }
  if (tone === "watch") {
    return "border-[color:var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning-foreground)]";
  }
  return "border-[color:var(--border-soft)] bg-[var(--surface-soft)] text-[var(--foreground)]";
}

export function OutdoorFitCard({ geodata }: OutdoorFitCardProps) {
  if (!geodata) {
    return (
      <WorkspaceCardShell eyebrow="Explorer view" title="Outdoor fit" loading={true} />
    );
  }

  const { verdict, signals, unchecked } = buildOutdoorFit(geodata);

  return (
    <WorkspaceCardShell eyebrow="Explorer view" title="Outdoor fit" subtitle={verdict}>
      {signals.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          Not enough data to assess outdoor suitability for this location.
        </p>
      ) : (
        signals.map((signal) => (
          <div
            key={signal.label}
            className={`rounded-[1.35rem] border p-4 ${toneClasses(signal.tone)}`}
          >
            <div className="text-xs uppercase tracking-[0.18em] opacity-70">
              {signal.label}
            </div>
            <div className="mt-1 text-sm font-semibold">{signal.verdict}</div>
            <div className="mt-1 text-xs leading-5 opacity-80">{signal.detail}</div>
          </div>
        ))
      )}
      {unchecked.length > 0 ? (
        <p className="text-xs leading-5 text-[var(--muted-foreground)]">
          Couldn&apos;t check: {unchecked.join(", ")}.
        </p>
      ) : null}
    </WorkspaceCardShell>
  );
}
