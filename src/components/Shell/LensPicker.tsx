import { Compass, Mountain, Target } from "lucide-react";
import type { ExplorerLens } from "@/lib/explorer-lenses";
import { cn } from "@/lib/utils";

const ICONS: Record<string, typeof Compass> = {
  "general-explore": Compass,
  "trail-scout": Mountain,
  "hunt-planner": Target,
};

interface LensPickerProps {
  lenses: ExplorerLens[];
  activeLensId: string | null;
  onSelectLens: (lensId: string) => void;
}

/** Discover, Trail or Hunt, the same three as the landing page and the phone. */
export function LensPicker({ lenses, activeLensId, onSelectLens }: LensPickerProps) {
  return (
    <div role="radiogroup" aria-label="Lens" className="space-y-1.5 px-1">
      {lenses.map((lens, index) => {
        const Icon = ICONS[lens.id] ?? Compass;
        const isActive = lens.id === activeLensId;
        return (
          <button
            key={lens.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={lens.shortLabel}
            title={`Press ${index + 1}`}
            onClick={() => onSelectLens(lens.id)}
            className={cn(
              "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:bg-[var(--surface-soft)]",
              isActive
                ? "border-[color:var(--accent)] bg-[var(--accent-soft)]"
                : "border-[color:var(--border-soft)] bg-[var(--surface-raised)]",
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--foreground-soft)]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[var(--foreground)]">{lens.shortLabel}</span>
              <span className="block text-xs leading-5 text-[var(--muted-foreground)]">{lens.tagline}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
