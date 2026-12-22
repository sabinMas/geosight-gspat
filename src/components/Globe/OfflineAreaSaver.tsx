"use client";

import { useEffect, useRef, useState } from "react";
import type maplibregl from "maplibre-gl";
import type { Coordinates } from "@/types";
import {
  OFFLINE_AREA_RADIUS_KM,
  clearSavedAreas,
  countSavedAreaTiles,
  describeDownloadSize,
  downloadTiles,
  planAreaTiles,
  type Bbox,
  type DownloadProgress,
  type TileTemplate,
} from "@/lib/offline-area";

interface OfflineAreaSaverProps {
  getMap: () => maplibregl.Map | null;
  center: Coordinates;
}

type SaverState =
  | { step: "idle" }
  | { step: "planning" }
  | { step: "confirm"; urls: string[] }
  | { step: "saving"; progress: DownloadProgress }
  | { step: "done"; progress: DownloadProgress }
  | { step: "error"; message: string };

interface SourceLike {
  type?: string;
  tiles?: string[];
  url?: string;
  minzoom?: number;
  maxzoom?: number;
  bounds?: Bbox;
  scheme?: "xyz" | "tms";
}

/** Tile URL templates for every tile source in the map's current style. */
async function collectTileTemplates(map: maplibregl.Map): Promise<TileTemplate[]> {
  const sources = (map.getStyle()?.sources ?? {}) as unknown as Record<string, SourceLike>;
  const templates: TileTemplate[] = [];
  for (const source of Object.values(sources)) {
    if (source.type !== "raster" && source.type !== "vector") continue;
    let { tiles, minzoom = 0, maxzoom = 22, bounds, scheme } = source;
    if (!tiles?.length && source.url) {
      try {
        const response = await fetch(source.url);
        const tileJson = (await response.json()) as SourceLike;
        tiles = tileJson.tiles;
        minzoom = tileJson.minzoom ?? minzoom;
        maxzoom = tileJson.maxzoom ?? maxzoom;
        bounds = tileJson.bounds ?? bounds;
        scheme = tileJson.scheme ?? scheme;
      } catch {
        continue;
      }
    }
    if (tiles?.length) templates.push({ template: tiles[0], templates: tiles, minzoom, maxzoom, bounds, scheme });
  }
  return templates;
}

/**
 * "Save this area for offline": downloads the map tiles for a few km around
 * the spot, for every layer that's on, so the map still draws with no signal.
 */
export function OfflineAreaSaver({ getMap, center }: OfflineAreaSaverProps) {
  const [state, setState] = useState<SaverState>({ step: "idle" });
  const [savedTiles, setSavedTiles] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const supported = typeof window !== "undefined" && "caches" in window;

  useEffect(() => {
    if (!supported) return;
    void countSavedAreaTiles().then(setSavedTiles);
    return () => abortRef.current?.abort();
  }, [supported]);

  if (!supported) return null;

  const plan = async () => {
    const map = getMap();
    if (!map) return;
    setState({ step: "planning" });
    const templates = await collectTileTemplates(map);
    const { urls } = planAreaTiles(templates, center, { pixelRatio: window.devicePixelRatio });
    setState(urls.length ? { step: "confirm", urls } : { step: "error", message: "No map tiles to save for this view." });
  };

  const save = async (urls: string[]) => {
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ step: "saving", progress: { done: 0, failed: 0, total: urls.length } });
    const result = await downloadTiles(
      urls,
      (progress) => setState({ step: "saving", progress }),
      controller.signal,
    );
    if (controller.signal.aborted) {
      setState({ step: "idle" });
    } else {
      setState({ step: "done", progress: result });
    }
    setSavedTiles(await countSavedAreaTiles());
  };

  const radiusMi = Math.round(OFFLINE_AREA_RADIUS_KM * 0.621371 * 10) / 10;

  return (
    <div className="mt-2 border-t border-[color:var(--border-soft)] pt-2">
      {state.step === "idle" || state.step === "planning" ? (
        <button
          type="button"
          onClick={() => void plan()}
          disabled={state.step === "planning"}
          className="flex min-h-11 w-full flex-col items-start rounded-xl border border-[color:var(--border-soft)] px-3 py-2 text-left hover:bg-[var(--surface-soft)]"
        >
          <span className="font-medium">
            {state.step === "planning" ? "Working out the download…" : "Save this area for offline"}
          </span>
          <span className="text-xs text-[var(--muted-foreground)]">
            The map around your spot, about {radiusMi} mi each way, with the layers that are on now.
          </span>
        </button>
      ) : null}

      {state.step === "confirm" ? (
        <div className="space-y-2 rounded-xl border border-[color:var(--border-soft)] px-3 py-2">
          <p className="text-xs">
            {state.urls.length.toLocaleString()} map tiles, {describeDownloadSize(state.urls.length)}. Best on Wi-Fi.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void save(state.urls)}
              className="min-h-11 flex-1 rounded-full bg-[var(--accent)] px-3 text-sm font-semibold text-[var(--accent-foreground)]"
            >
              Download
            </button>
            <button
              type="button"
              onClick={() => setState({ step: "idle" })}
              className="min-h-11 flex-1 rounded-full border border-[color:var(--border-soft)] px-3 text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {state.step === "saving" ? (
        <div className="space-y-2 rounded-xl border border-[color:var(--border-soft)] px-3 py-2" role="status">
          <p className="text-xs">
            Saving map: {state.progress.done + state.progress.failed} of {state.progress.total}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-soft)]">
            <div
              className="h-full bg-[var(--accent)] transition-[width]"
              style={{
                width: `${Math.round(((state.progress.done + state.progress.failed) / Math.max(1, state.progress.total)) * 100)}%`,
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="min-h-11 w-full rounded-full border border-[color:var(--border-soft)] px-3 text-sm font-medium"
          >
            Stop
          </button>
        </div>
      ) : null}

      {state.step === "done" ? (
        <div className="space-y-1 rounded-xl border border-[color:var(--border-soft)] px-3 py-2" role="status">
          <p className="text-xs font-semibold text-[var(--foreground)]">
            {state.progress.failed === 0
              ? "This area is saved. The map will draw here with no signal."
              : `Saved ${state.progress.done} of ${state.progress.total} tiles. ${state.progress.failed} didn't download; try again with better signal.`}
          </p>
          <button
            type="button"
            onClick={() => setState({ step: "idle" })}
            className="min-h-11 text-xs font-medium text-[var(--accent)]"
          >
            Save another area
          </button>
        </div>
      ) : null}

      {state.step === "error" ? (
        <p className="px-2 text-xs text-[var(--muted-foreground)]" role="status">
          {state.message}
        </p>
      ) : null}

      {savedTiles > 0 && state.step !== "saving" ? (
        <button
          type="button"
          onClick={() =>
            void clearSavedAreas().then(() => {
              setSavedTiles(0);
              setState({ step: "idle" });
            })
          }
          className="mt-1 min-h-11 px-2 text-xs text-[var(--muted-foreground)] underline"
        >
          Remove saved map areas ({describeDownloadSize(savedTiles)})
        </button>
      ) : null}
    </div>
  );
}
