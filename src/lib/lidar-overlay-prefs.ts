import { LIDAR_OVERLAYS, type LidarOverlayId } from "@/lib/map-layers";

/**
 * Which LiDAR overlays are on. The 2D map and the 3D globe share one saved
 * choice, so turning on slope in one view keeps it on in the other.
 */
export const LIDAR_OVERLAY_STORAGE_KEY = "geosight.lidarOverlays";
export const DEFAULT_LIDAR_OVERLAYS: LidarOverlayId[] = ["hillshade"];

export function parseStoredLidarOverlays(raw: string | null): LidarOverlayId[] {
  if (!raw) return DEFAULT_LIDAR_OVERLAYS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_LIDAR_OVERLAYS;
    const valid = new Set<string>(LIDAR_OVERLAYS.map((overlay) => overlay.id));
    return parsed.filter(
      (id): id is LidarOverlayId => typeof id === "string" && valid.has(id),
    );
  } catch {
    return DEFAULT_LIDAR_OVERLAYS;
  }
}

export function readStoredLidarOverlays(): LidarOverlayId[] {
  if (typeof window === "undefined") return DEFAULT_LIDAR_OVERLAYS;
  try {
    return parseStoredLidarOverlays(window.localStorage.getItem(LIDAR_OVERLAY_STORAGE_KEY));
  } catch {
    return DEFAULT_LIDAR_OVERLAYS;
  }
}

export function writeStoredLidarOverlays(active: LidarOverlayId[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LIDAR_OVERLAY_STORAGE_KEY, JSON.stringify(active));
  } catch {
    // Private mode or full storage: the choice just won't be remembered.
  }
}

/** Overlays in a fixed draw order (hillshade under slope under contours). */
export function orderedOverlays(active: LidarOverlayId[]): LidarOverlayId[] {
  return LIDAR_OVERLAYS.map((overlay) => overlay.id).filter((id) => active.includes(id));
}
