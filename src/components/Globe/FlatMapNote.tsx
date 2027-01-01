import { Button } from "@/components/ui/button";

interface FlatMapNoteProps {
  /** The 3D globe was tried here and couldn't start. */
  globeFailed: boolean;
  /** Left out when trying the globe again can't help. */
  onShowGlobe?: () => void;
}

/** Stands in for the drawing tools and extra layers, which only the 3D globe has. */
export function FlatMapNote({ globeFailed, onShowGlobe }: FlatMapNoteProps) {
  return (
    <div className="w-40 space-y-2 text-xs leading-5 text-[var(--foreground-soft)]">
      <p>
        {globeFailed
          ? "Drawing and extra layers need the 3D globe, which couldn't start here."
          : "Drawing and extra layers work on the 3D globe."}
      </p>
      {onShowGlobe ? (
        <Button type="button" size="sm" variant="secondary" className="w-full rounded-full" onClick={onShowGlobe}>
          {globeFailed ? "Try 3D again" : "Switch to 3D"}
        </Button>
      ) : null}
    </div>
  );
}
