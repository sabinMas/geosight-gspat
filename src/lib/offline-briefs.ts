import type { GeodataResult } from "@/types";

/**
 * Keeps the last few location briefs on the device so the field view still
 * has something useful when the phone loses signal.
 */

const STORAGE_KEY = "geosight.savedBriefs.v1";
const MAX_SAVED = 8;
/** A saved brief counts as "here" when it is within this distance. */
const MATCH_RADIUS_KM = 1.5;

export interface SavedBrief {
  lat: number;
  lng: number;
  savedAt: number;
  data: GeodataResult;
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

export function saveBrief(
  lat: number,
  lng: number,
  data: GeodataResult,
  storage: Storage | null = getStorage(),
  now = Date.now(),
): void {
  if (!storage) return;
  const others = readSavedBriefs(storage).filter(
    (entry) => haversineKm(entry.lat, entry.lng, lat, lng) > 0.05,
  );
  let next: SavedBrief[] = [{ lat, lng, savedAt: now, data }, ...others].slice(0, MAX_SAVED);
  // If storage is full, drop the oldest entries until it fits.
  while (next.length > 0) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
      return;
    } catch {
      next = next.slice(0, -1);
    }
  }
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
