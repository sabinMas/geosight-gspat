import type { GeodataResult } from "@/types";

/**
 * Keeps the last few location briefs on the device so the field view still
 * has something useful when the phone loses signal.
 */

const STORAGE_KEY = "geosight.savedBriefs.v1";
const MAX_SAVED = 8;
/** Briefs the user chose to keep, on top of the recent ones. */
const MAX_PINNED = 20;
/** Two saves this close are the same spot. */
const SAME_SPOT_KM = 0.05;
/** A saved brief counts as "here" when it is within this distance. */
const MATCH_RADIUS_KM = 1.5;

export interface SavedBrief {
  lat: number;
  lng: number;
  savedAt: number;
  data: GeodataResult;
  /** Place name, for briefs the user kept on purpose. */
  name?: string;
  /** Kept on purpose: not pushed out by newer recent briefs. */
  pinned?: boolean;
}

/** Round to about 11 m so nearby taps share one cache entry and request. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readSavedBriefs(storage: Storage | null = getStorage()): SavedBrief[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SavedBrief =>
        !!entry &&
        typeof entry === "object" &&
        typeof (entry as SavedBrief).lat === "number" &&
        typeof (entry as SavedBrief).lng === "number" &&
        typeof (entry as SavedBrief).savedAt === "number" &&
        !!(entry as SavedBrief).data,
    );
  } catch {
    return [];
  }
}

/**
 * Write the list, newest first, keeping at most MAX_PINNED kept briefs and
 * MAX_SAVED recent ones. If storage is full, drop the oldest recent briefs
 * first, then the oldest kept ones, until it fits.
 */
function writeBriefs(storage: Storage, entries: SavedBrief[]): void {
  let pinnedCount = 0;
  let recentCount = 0;
  let next = entries.filter((entry) => {
    if (entry.pinned) return (pinnedCount += 1) <= MAX_PINNED;
    return (recentCount += 1) <= MAX_SAVED;
  });
  while (next.length > 0) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
      return;
    } catch {
      let drop = -1;
      for (let i = next.length - 1; i >= 0; i -= 1) {
        if (!next[i].pinned) {
          drop = i;
          break;
        }
      }
      if (drop === -1) drop = next.length - 1;
      next = next.filter((_, index) => index !== drop);
    }
  }
}

function sameSpot(entry: SavedBrief, lat: number, lng: number): boolean {
  return haversineKm(entry.lat, entry.lng, lat, lng) <= SAME_SPOT_KM;
}

export function saveBrief(
  lat: number,
  lng: number,
  data: GeodataResult,
  storage: Storage | null = getStorage(),
  now = Date.now(),
): void {
  if (!storage) return;
  const all = readSavedBriefs(storage);
  const previous = all.find((entry) => sameSpot(entry, lat, lng));
  const entry: SavedBrief = { lat, lng, savedAt: now, data };
  // A fresh copy of a kept brief stays kept, under the same name.
  if (previous?.pinned) entry.pinned = true;
  if (previous?.name) entry.name = previous.name;
  writeBriefs(storage, [entry, ...all.filter((item) => item !== previous)]);
}

/** Keep this brief on the phone until the user removes it. */
export function pinBrief(
  lat: number,
  lng: number,
  name: string | null,
  data: GeodataResult,
  storage: Storage | null = getStorage(),
  now = Date.now(),
): void {
  if (!storage) return;
  const all = readSavedBriefs(storage);
  const previous = all.find((entry) => sameSpot(entry, lat, lng));
  const entry: SavedBrief = { lat, lng, savedAt: now, data, pinned: true };
  const label = name?.trim() || previous?.name;
  if (label) entry.name = label;
  writeBriefs(storage, [entry, ...all.filter((item) => item !== previous)]);
}

/** Stop keeping this brief; it stays as a recent one until newer ones push it out. */
export function unpinBrief(lat: number, lng: number, storage: Storage | null = getStorage()): void {
  if (!storage) return;
  const all = readSavedBriefs(storage);
  writeBriefs(
    storage,
    all.map((entry) => (entry.pinned && sameSpot(entry, lat, lng) ? { ...entry, pinned: false } : entry)),
  );
}

export function isBriefPinned(lat: number, lng: number, storage: Storage | null = getStorage()): boolean {
  return readSavedBriefs(storage).some((entry) => entry.pinned && sameSpot(entry, lat, lng));
}

/** Kept briefs first, then recent ones, newest first within each. */
export function listSavedBriefs(storage: Storage | null = getStorage()): SavedBrief[] {
  return readSavedBriefs(storage).sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    return b.savedAt - a.savedAt;
  });
}

export function findSavedBrief(
  lat: number,
  lng: number,
  storage: Storage | null = getStorage(),
): SavedBrief | null {
  let best: SavedBrief | null = null;
  let bestKm = Infinity;
  for (const entry of readSavedBriefs(storage)) {
    const km = haversineKm(entry.lat, entry.lng, lat, lng);
    if (km <= MATCH_RADIUS_KM && km < bestKm) {
      best = entry;
      bestKm = km;
    }
  }
  return best;
}

export function describeSavedAge(savedAt: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - savedAt) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
}
