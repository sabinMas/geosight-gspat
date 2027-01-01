"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface TerrainViewerProps {
  exaggeration: number;
  onExaggerationChange: (value: number) => void;
}

export function TerrainViewer({
  exaggeration,
  onExaggerationChange,
}: TerrainViewerProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Terrain view</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <label className="block text-sm text-[var(--foreground-soft)]">
          Hill height on the 3D globe:{" "}
          <span className="font-semibold text-[var(--foreground)]">{exaggeration.toFixed(1)} times</span>
          <input
            type="range"
            min={1}
            max={5}
            step={0.1}
            value={exaggeration}
            onChange={(event) => onExaggerationChange(Number(event.target.value))}
            aria-describedby="terrain-height-note"
            className="mt-3 w-full accent-[var(--accent-text)]"
          />
        </label>
        <p id="terrain-height-note" className="text-sm leading-6 text-[var(--muted-foreground)]">
          At 1.0 the hills have their true shape. Turn it up to make small rises and dips easier to
          see. It changes only how the globe looks, not the readings or the score.
        </p>
      </CardContent>
    </Card>
  );
}
