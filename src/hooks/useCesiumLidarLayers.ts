"use client";

import { useEffect, useRef } from "react";
import {
  Credit,
  Rectangle,
  SplitDirection,
  UrlTemplateImageryProvider,
  WebMercatorTilingScheme,
  type ImageryLayer,
  type Viewer,
} from "cesium";
import {
  LIDAR_OVERLAYS,
  US_3DEP_BOUNDS,
  lidarCesiumTileUrl,
  type LidarOverlayId,
} from "@/lib/map-layers";
import { orderedOverlays } from "@/lib/lidar-overlay-prefs";

interface UseCesiumLidarLayersProps {
  viewerRef: React.RefObject<Viewer | null>;
  viewerReady: boolean;
  active: LidarOverlayId[];
  /** Divider position (percent from the left) while the swipe is on, else null. */
  swipePercent: number | null;
}

/** 3DEP tiles stop gaining detail past this level, and the service is slow. */
const MAX_LEVEL = 17;
const SWIPE_KEY = "swipe";

function isViewerUsable(viewer: Viewer | null | undefined): viewer is Viewer {
  return !!viewer && !viewer.isDestroyed();
}

function makeProvider(rasterFunction: string): UrlTemplateImageryProvider {
  const [west, south, east, north] = US_3DEP_BOUNDS;
  return new UrlTemplateImageryProvider({
    url: lidarCesiumTileUrl(rasterFunction),
    tilingScheme: new WebMercatorTilingScheme(),
    rectangle: Rectangle.fromDegrees(west, south, east, north),
    tileWidth: 256,
    tileHeight: 256,
    maximumLevel: MAX_LEVEL,
    credit: new Credit("USGS 3DEP"),
  });
}

function removeLayer(viewer: Viewer, layer: ImageryLayer) {
  if (viewer.imageryLayers.contains(layer)) viewer.imageryLayers.remove(layer, true);
}

/**
 * Drapes the USGS 3DEP bare-earth overlays (hillshade, slope, contours) over
 * the 3D terrain, the same layers the 2D map offers. With the swipe on, a
 * full-strength hillshade covers only the right side of the divider, using
 * Cesium's own split screen, so the left side keeps the satellite view.
 */
export function useCesiumLidarLayers({
  viewerRef,
  viewerReady,
  active,
  swipePercent,
}: UseCesiumLidarLayersProps) {
  const layersRef = useRef<Map<string, ImageryLayer>>(new Map());

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isViewerUsable(viewer) || !viewerReady) return;
    const layers = layersRef.current;
    const wanted = orderedOverlays(active);

    for (const [id, layer] of layers.entries()) {
      if (id === SWIPE_KEY) continue;
      if (!wanted.includes(id as LidarOverlayId)) {
        removeLayer(viewer, layer);
        layers.delete(id);
      }
    }

    for (const id of wanted) {
      const overlay = LIDAR_OVERLAYS.find((item) => item.id === id);
      if (!overlay) continue;
      let layer = layers.get(id);
      if (!layer || !viewer.imageryLayers.contains(layer)) {
        layer = viewer.imageryLayers.addImageryProvider(makeProvider(overlay.rasterFunction));
        layers.set(id, layer);
      }
      layer.alpha = overlay.opacity;
      // Keep the draw order fixed: each later overlay sits above the earlier ones.
      viewer.imageryLayers.raiseToTop(layer);
    }

    const swipeLayer = layers.get(SWIPE_KEY);
    if (swipeLayer && viewer.imageryLayers.contains(swipeLayer)) {
      viewer.imageryLayers.raiseToTop(swipeLayer);
    }
    viewer.scene.requestRender();
  }, [viewerRef, viewerReady, active]);

  const swipeOn = swipePercent !== null;

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isViewerUsable(viewer) || !viewerReady) return;
    const layers = layersRef.current;
    const existing = layers.get(SWIPE_KEY);

    if (!swipeOn) {
      if (existing) {
        removeLayer(viewer, existing);
        layers.delete(SWIPE_KEY);
      }
      viewer.scene.requestRender();
      return;
    }

    if (!existing || !viewer.imageryLayers.contains(existing)) {
      const hillshade = LIDAR_OVERLAYS.find((item) => item.id === "hillshade");
      if (!hillshade) return;
      const layer = viewer.imageryLayers.addImageryProvider(makeProvider(hillshade.rasterFunction));
      layer.alpha = 1;
      layer.splitDirection = SplitDirection.RIGHT;
      viewer.imageryLayers.raiseToTop(layer);
      layers.set(SWIPE_KEY, layer);
    }
    viewer.scene.requestRender();
  }, [viewerRef, viewerReady, swipeOn]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!isViewerUsable(viewer) || !viewerReady || swipePercent === null) return;
    viewer.scene.splitPosition = swipePercent / 100;
    viewer.scene.requestRender();
  }, [viewerRef, viewerReady, swipePercent]);

  // Take every layer down when the globe unmounts or the viewer is replaced.
  useEffect(() => {
    const layers = layersRef.current;
    return () => {
      const viewer = viewerRef.current;
      if (isViewerUsable(viewer)) {
        for (const layer of layers.values()) removeLayer(viewer, layer);
      }
      layers.clear();
    };
  }, [viewerRef, viewerReady]);
}
