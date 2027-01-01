"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bookmark, Download, MapPin } from "lucide-react";
import { downloadTextFile } from "@/lib/export";
import { buildGpx } from "@/lib/gpx";
import { getLensLabel, normalizeProfileId } from "@/lib/lenses";
import {
  describeSavedAge,
  listSavedBriefs,
  pinBrief,
  unpinBrief,
  type SavedBrief,
} from "@/lib/offline-briefs";
import {
  putBack,
  readSavedSites,
  savedPlaceTitle,
  SAVED_SITES_KEY,
  takeOut,
  type RemovedItem,
} from "@/lib/saved-places";
import { SavedSite } from "@/types";

type Undo =
  | { kind: "site"; title: string; removed: RemovedItem<SavedSite> }
  | { kind: "brief"; title: string; brief: SavedBrief };

const keptBriefs = () => listSavedBriefs().filter((brief) => brief.pinned);

function profileLabel(profileId: string): string {
  const normalized = normalizeProfileId(profileId) ?? profileId;
  // Discover runs on the older field research profile.
  if (normalized === "field-research") return "Discover";
  return getLensLabel(normalized) || normalized;
}

function coordinatesLabel(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function briefTitle(brief: SavedBrief): string {
  return brief.name || coordinatesLabel(brief.lat, brief.lng);
}

function exploreHref(lat: number, lng: number, name: string, profileId?: string): string {
  const params = new URLSearchParams({ lat: lat.toFixed(6), lng: lng.toFixed(6), location: name });
  if (profileId) params.set("profile", normalizeProfileId(profileId) ?? profileId);
  return `/explore?${params.toString()}`;
}

function downloadSitesGpx(sites: SavedSite[]) {
  const gpx = buildGpx(
    sites.map((site) => ({
      ...site.coordinates,
      name: site.regionName || site.name,
      elevationM: site.geodata?.elevationMeters ?? null,
      description: site.name,
    })),
    "GeoSight saved sites",
  );
  downloadTextFile(gpx, "geosight-saved-sites.gpx", "application/gpx+xml");
}

function PlaceRow({
  title,
  detail,
  score,
  href,
  onRemove,
}: {
  title: string;
  detail: string;
  /** Left out for phone briefs; null when a place had too little data to score. */
  score?: number | null;
  href: string;
  onRemove: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-5 py-4">
      {score !== undefined ? (
        <span className="shrink-0 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--foreground)]">
          {score === null ? "No score" : `${Math.round(score)}/100`}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[var(--foreground)]">{title}</p>
        <p className="mt-0.5 truncate text-xs text-[var(--muted-foreground)]">{detail}</p>
      </div>
      <div className="flex w-full shrink-0 gap-2 sm:w-auto">
        <Link
          href={href}
          aria-label={`Open ${title}`}
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)] px-4 text-sm font-medium text-[var(--foreground)]"
        >
          Open
        </Link>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${title}`}
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-[color:var(--border-soft)] px-4 text-sm font-medium text-[var(--foreground)] transition-colors hover:border-[color:var(--danger-border)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-foreground)]"
        >
          Remove
        </button>
      </div>
    </li>
  );
}

export default function SavedPlacesPage() {
  const [sites, setSites] = useState<SavedSite[]>([]);
  const [briefs, setBriefs] = useState<SavedBrief[]>([]);
  const [ready, setReady] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);

  useEffect(() => {
    try {
      setSites(readSavedSites(window.localStorage));
      setBriefs(keptBriefs());
    } catch {
      // Storage is blocked in this browser, so there's nothing to list.
    }
    setReady(true);
  }, []);

  const storeSites = (next: SavedSite[]) => {
    window.localStorage.setItem(SAVED_SITES_KEY, JSON.stringify(next));
    setSites(next);
  };

  const removeSite = (site: SavedSite) => {
    const { rest, removed } = takeOut(sites, site);
    if (!removed) return;
    storeSites(rest);
    setUndo({ kind: "site", title: savedPlaceTitle(site), removed });
  };

  const removeBrief = (brief: SavedBrief) => {
    unpinBrief(brief.lat, brief.lng);
    setBriefs(keptBriefs());
    setUndo({ kind: "brief", title: briefTitle(brief), brief });
  };

  const handleUndo = () => {
    if (!undo) return;
    if (undo.kind === "site") {
      storeSites(putBack(sites, undo.removed));
    } else {
      const { lat, lng, name, data, savedAt } = undo.brief;
      // Keep the time it was really saved, so its age stays honest.
      pinBrief(lat, lng, name ?? null, data, window.localStorage, savedAt);
      setBriefs(keptBriefs());
    }
    setUndo(null);
  };

  return (
    <main id="main-content" className="min-h-screen bg-[var(--background)] px-4 py-10 text-[var(--foreground)] sm:px-8">
      <div className="mx-auto max-w-3xl">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              GeoSight
            </Link>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Saved places</h1>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {sites.length > 0 ? (
              <button
                type="button"
                onClick={() => downloadSitesGpx(sites)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--border-soft)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-soft)]"
              >
                <Download className="h-3.5 w-3.5" />
                GPX
              </button>
            ) : null}
            <Link
              href="/explore"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90"
            >
              <MapPin className="h-3.5 w-3.5" />
              Open the map
            </Link>
          </div>
        </div>

        <div role="status">
          {undo ? (
            <p className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-raised)] py-1 pl-5 pr-1 text-sm">
              <span className="min-w-0 truncate">Removed {undo.title}.</span>
              <button
                type="button"
                onClick={handleUndo}
                className="min-h-11 shrink-0 rounded-full px-4 font-semibold underline underline-offset-2"
              >
                Undo
              </button>
            </p>
          ) : null}
        </div>

        {/* Content */}
        {!ready ? (
          <div className="flex items-center justify-center py-24">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-[color:var(--border-soft)] border-t-[var(--accent)]" />
          </div>
        ) : null}

        {ready && sites.length === 0 && briefs.length === 0 ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-raised)] px-8 py-16 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-soft)]">
              <Bookmark className="h-5 w-5 text-[var(--muted-foreground)]" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[var(--foreground)]">No saved places yet</p>
              {/* The two screens keep places in different ways. */}
              <p className="mt-1 text-sm text-[var(--muted-foreground)] lg:hidden">
                Open a place on the map, pull up its brief and tap &quot;Keep this brief on my phone&quot;. It opens with no
                signal too.
              </p>
              <p className="mt-1 hidden text-sm text-[var(--muted-foreground)] lg:block">
                Open a place on the map, then press &quot;Save site&quot; on its card.
              </p>
            </div>
          </div>
        ) : null}

        {briefs.length > 0 ? (
          <section aria-labelledby="kept-heading" className="mb-8">
            <h2 id="kept-heading" className="text-base font-semibold">
              Kept on this phone
            </h2>
            <p className="mb-3 mt-0.5 text-xs text-[var(--muted-foreground)]">
              Briefs you kept. They open with no signal.
            </p>
            <ul className="space-y-2">
              {briefs.map((brief) => (
                <PlaceRow
                  key={`${brief.lat},${brief.lng}`}
                  title={briefTitle(brief)}
                  detail={`${coordinatesLabel(brief.lat, brief.lng)} · saved ${describeSavedAge(brief.savedAt)}`}
                  href={exploreHref(brief.lat, brief.lng, briefTitle(brief))}
                  onRemove={() => removeBrief(brief)}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {sites.length > 0 ? (
          <section aria-labelledby="saved-heading">
            <h2 id="saved-heading" className="mb-3 text-base font-semibold">
              Saved from the map
            </h2>
            <ul className="space-y-2">
              {sites.map((site) => (
                <PlaceRow
                  key={site.id}
                  title={savedPlaceTitle(site)}
                  detail={[
                    site.regionName && site.regionName !== savedPlaceTitle(site)
                      ? site.regionName
                      : coordinatesLabel(site.coordinates.lat, site.coordinates.lng),
                    site.profileId ? profileLabel(site.profileId) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  score={site.score?.total}
                  href={exploreHref(
                    site.coordinates.lat,
                    site.coordinates.lng,
                    site.regionName || site.name,
                    site.profileId,
                  )}
                  onRemove={() => removeSite(site)}
                />
              ))}
            </ul>
          </section>
        ) : null}

        {sites.length + briefs.length > 0 ? (
          <p className="mt-4 text-center text-xs text-[var(--muted-foreground)]">
            {sites.length + briefs.length} {sites.length + briefs.length === 1 ? "place" : "places"}, kept in this browser
            only
          </p>
        ) : null}
      </div>
    </main>
  );
}
