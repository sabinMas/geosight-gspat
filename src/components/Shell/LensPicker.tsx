import { Compass, FlaskConical, Mountain, ShieldAlert, Target, Trees, Zap } from "lucide-react";
import type { ExplorerLens } from "@/lib/explorer-lenses";
import { cn } from "@/lib/utils";
import type { MissionProfile } from "@/types";

const ICONS: Record<string, typeof Compass> = {
  "general-explore": Compass,
  "trail-scout": Mountain,
  "hunt-planner": Target,
  hiking: Trees,
  "field-research": FlaskConical,
  "emergency-response": ShieldAlert,
  "energy-solar": Zap,
};

interface LensPickerProps {
  lenses: ExplorerLens[];
  activeLensId: string | null;
  onSelectLens: (lensId: string) => void;
  /** The profiles GeoSight had before Discover, Trail and Hunt. */
  olderLenses: MissionProfile[];
  /** The older one in use, when none of the three is on. */
  activeOlderId: string | null;
  onSelectOlder: (profile: MissionProfile) => void;
}

/**
 * Discover, Trail or Hunt, the same three as the landing page and the phone,
 * with the older ones folded away below.
 */
export function LensPicker({
  lenses,
  activeLensId,
  onSelectLens,
  olderLenses,
  activeOlderId,
  onSelectOlder,
}: LensPickerProps) {
  const olderOn = olderLenses.find((profile) => profile.id === activeOlderId);
  return (
    <div className="space-y-2 px-1">
      <div role="radiogroup" aria-label="Lens" className="space-y-1.5">
        {lenses.map((lens, index) => (
          <LensOption
            key={lens.id}
            id={lens.id}
            name={lens.shortLabel}
            tagline={lens.tagline}
            hint={`Press ${index + 1}`}
            isActive={lens.id === activeLensId}
            onSelect={() => onSelectLens(lens.id)}
          />
        ))}
      </div>
      <details>
        <summary className="flex min-h-9 cursor-pointer items-center rounded-xl px-3 text-xs text-[var(--muted-foreground)] hover:bg-[var(--surface-soft)] pointer-coarse:min-h-11">
          {olderOn ? `Older lenses, ${olderOn.name} is on` : "Older lenses"}
        </summary>
        <div role="radiogroup" aria-label="Older lenses" className="mt-1.5 space-y-1.5">
          {olderLenses.map((profile) => (
            <LensOption
              key={profile.id}
              id={profile.id}
              name={profile.name}
              tagline={profile.tagline}
              isActive={profile === olderOn}
              onSelect={() => onSelectOlder(profile)}
            />
          ))}
        </div>
      </details>
    </div>
  );
}

function LensOption({
  id,
  name,
  tagline,
  hint,
  isActive,
  onSelect,
}: {
  id: string;
  name: string;
  tagline: string;
  hint?: string;
  isActive: boolean;
  onSelect: () => void;
}) {
  const Icon = ICONS[id] ?? Compass;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isActive}
      aria-label={name}
      title={hint}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:bg-[var(--surface-soft)]",
        isActive
          ? "border-[color:var(--accent)] bg-[var(--accent-soft)]"
          : "border-[color:var(--border-soft)] bg-[var(--surface-raised)]",
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--foreground-soft)]" aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-[var(--foreground)]">{name}</span>
        <span className="block text-xs leading-5 text-[var(--muted-foreground)]">{tagline}</span>
      </span>
    </button>
  );
}
