import { MapPinOff } from "lucide-react";

/** Shown in place of the map when this device can't draw WebGL maps. */
export function NoMapNotice() {
  return (
    <div className="absolute inset-0 flex items-start justify-center px-5 pt-24 lg:pl-[calc(var(--map-left)+10rem)] lg:pr-[calc(var(--map-right)+4rem)]">
      <div className="max-w-sm rounded-3xl border border-[color:var(--border-soft)] bg-[var(--surface-panel)] p-5 text-center shadow-[var(--shadow-soft)]">
        <MapPinOff className="mx-auto h-6 w-6 text-[var(--muted-foreground)]" aria-hidden />
        <h2 className="mt-3 text-base font-semibold text-[var(--foreground)]">
          This browser can&apos;t draw maps
        </h2>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          WebGL is turned off or not supported here. Briefs still work: search a place, type
          coordinates, or use your location.
        </p>
      </div>
    </div>
  );
}
