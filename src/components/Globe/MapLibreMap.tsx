"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { OfflineAreaSaver } from "@/components/Globe/OfflineAreaSaver";
import type { Coordinates, GlobeViewMode, RegionSelection } from "@/types";
import {
  LIDAR_OVERLAYS,
  LIDAR_SOURCE_NOTE,
  NOT_FOR_NAVIGATION_NOTE,
  US_3DEP_BOUNDS,
  USGS_ATTRIBUTION,
  basemapStyle,
  lidarSourceId,
  lidarTileUrl,
  overlayTileUrl,
  type LidarOverlayId,
} from "@/lib/map-layers";
import {
  SWIPE_DEFAULT,
  forestClipPath,
  swipeFromKey,
  swipePercentFromPointer,
} from "@/lib/swipe";
import { useMapTerrain } from "@/hooks/useMapTerrain";
import {
  PUBLIC_LAND_COLOR,
  PUBLIC_LAND_FILL_OPACITY,
  PUBLIC_LAND_LEGEND,
  PUBLIC_LAND_MIN_ZOOM,
  PUBLIC_LAND_NOTE,
  PUBLIC_LAND_SOURCE_ID,
  bboxContains,
  bboxTouchesUs,
  fetchPublicLand,
  paddedFetchBbox,
  type Bbox,
} from "@/lib/public-land-layer";
import {
  WALKING_RINGS_SOURCE_ID,
  buildWalkingRings,
  describeWalkingPace,
  walkingRingLabels,
} from "@/lib/walking-rings";
import { isInOrNearUs } from "@/lib/us-territory";
import { phoneMapPadding, phoneSpotLift } from "@/lib/phone-sheet";
import { cn } from "@/lib/utils";
import { USER_ACCURACY_SOURCE_ID, accuracyCircle, distanceKm, type UserFix } from "@/lib/way-back";

interface MapLibreMapProps {
  selectedPoint: Coordinates;
  selectedRegion: RegionSelection;
  globeViewMode: GlobeViewMode;
  /** Survey year and resolution under the selected spot, when known. */
  spotSurvey?: string | null;
  /** Set when USGS didn't answer the LiDAR check, to ask it again. */
  onRetrySurvey?: () => void;
  /** Ground slope at the selected spot, for walking-time rings. */
  spotSlopeDegrees?: number | null;
  /** Live GPS fix while the phone is following the user, drawn as a blue dot. */
  userFix?: UserFix | null;
  /** A demo step turns the forest vs bare earth split on or off. */
  forestSwipe?: boolean;
  onPointSelect: (coords: Coordinates) => void;
}

const REGION_SOURCE_ID = "selected-region";
const OVERLAY_STORAGE_KEY = "geosight.lidarOverlays";
const DEFAULT_OVERLAYS: LidarOverlayId[] = ["hillshade"];

function readStoredOverlays(): LidarOverlayId[] {
  if (typeof window === "undefined") return DEFAULT_OVERLAYS;
  try {
    const raw = window.localStorage.getItem(OVERLAY_STORAGE_KEY);
    if (!raw) return DEFAULT_OVERLAYS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_OVERLAYS;
    const valid = new Set<string>(LIDAR_OVERLAYS.map((overlay) => overlay.id));
    return parsed.filter(
      (id): id is LidarOverlayId => typeof id === "string" && valid.has(id),
    );
  } catch {
    return DEFAULT_OVERLAYS;
  }
}

function applyOverlays(map: maplibregl.Map, active: LidarOverlayId[]) {
  for (const overlay of LIDAR_OVERLAYS) {
    const sourceId = lidarSourceId(overlay.id);
    const layerId = `${sourceId}-layer`;
    if (!active.includes(overlay.id)) {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
      if (map.getSource(sourceId)) map.removeSource(sourceId);
      continue;
    }
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: "raster",
        tiles: [overlayTileUrl(overlay)],
        tileSize: 256,
        bounds: US_3DEP_BOUNDS,
        minzoom: overlay.minZoom ?? 6,
        maxzoom: 17,
        attribution: USGS_ATTRIBUTION,
      });
    }
    if (!map.getLayer(layerId)) {
      // Keep overlays under the selected-region outline.
      const before = map.getLayer(`${REGION_SOURCE_ID}-fill`)
        ? `${REGION_SOURCE_ID}-fill`
        : undefined;
      map.addLayer(
        {
          id: layerId,
          type: "raster",
          source: sourceId,
          minzoom: overlay.minZoom ?? 6,
          paint: { "raster-opacity": overlay.opacity, "raster-fade-duration": 150 },
        },
        before,
      );
    }
  }
}

const PUBLIC_LAND_STORAGE_KEY = "geosight.publicLand";
const WALKING_STORAGE_KEY = "geosight.walkingRings";
const WALKING_LINE_ID = `${WALKING_RINGS_SOURCE_ID}-line`;

function applyWalkingRings(map: maplibregl.Map, on: boolean, data: GeoJSON.FeatureCollection | null) {
  if (!on || !data) {
    if (map.getLayer(WALKING_LINE_ID)) map.removeLayer(WALKING_LINE_ID);
    if (map.getSource(WALKING_RINGS_SOURCE_ID)) map.removeSource(WALKING_RINGS_SOURCE_ID);
    return;
  }
  const source = map.getSource(WALKING_RINGS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
  } else {
    map.addSource(WALKING_RINGS_SOURCE_ID, { type: "geojson", data });
  }
  if (!map.getLayer(WALKING_LINE_ID)) {
    map.addLayer({
      id: WALKING_LINE_ID,
      type: "line",
      source: WALKING_RINGS_SOURCE_ID,
      paint: {
        "line-color": "#facc15",
        "line-width": ["match", ["get", "minutes"], 60, 2.5, 30, 2, 1.5],
        "line-opacity": 0.9,
        "line-dasharray": [3, 2],
      },
    });
  }
}
const USER_ACCURACY_FILL_ID = `${USER_ACCURACY_SOURCE_ID}-fill`;
const USER_ACCURACY_LINE_ID = `${USER_ACCURACY_SOURCE_ID}-line`;

/** The GPS accuracy circle around the user, kept on top of every other layer. */
function applyUserAccuracy(map: maplibregl.Map, fix: UserFix | null) {
  if (!fix) {
    if (map.getLayer(USER_ACCURACY_LINE_ID)) map.removeLayer(USER_ACCURACY_LINE_ID);
    if (map.getLayer(USER_ACCURACY_FILL_ID)) map.removeLayer(USER_ACCURACY_FILL_ID);
    if (map.getSource(USER_ACCURACY_SOURCE_ID)) map.removeSource(USER_ACCURACY_SOURCE_ID);
    return;
  }
  const data = accuracyCircle(fix);
  const source = map.getSource(USER_ACCURACY_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
  } else {
    map.addSource(USER_ACCURACY_SOURCE_ID, { type: "geojson", data });
  }
  if (!map.getLayer(USER_ACCURACY_FILL_ID)) {
    map.addLayer({
      id: USER_ACCURACY_FILL_ID,
      type: "fill",
      source: USER_ACCURACY_SOURCE_ID,
      paint: { "fill-color": "#3b82f6", "fill-opacity": 0.15 },
    });
  }
  if (!map.getLayer(USER_ACCURACY_LINE_ID)) {
    map.addLayer({
      id: USER_ACCURACY_LINE_ID,
      type: "line",
      source: USER_ACCURACY_SOURCE_ID,
      paint: { "line-color": "#3b82f6", "line-width": 1, "line-opacity": 0.6 },
    });
  }
}

const PUBLIC_LAND_FILL_ID = `${PUBLIC_LAND_SOURCE_ID}-fill`;
const PUBLIC_LAND_LINE_ID = `${PUBLIC_LAND_SOURCE_ID}-line`;
const EMPTY_COLLECTION: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

type PublicLandState = "idle" | "loading" | "done" | "truncated" | "zoom" | "outside" | "failed";

/** PAD-US outlines, kept above the LiDAR rasters and under the region outline. */
function applyPublicLand(
  map: maplibregl.Map,
  on: boolean,
  data: GeoJSON.FeatureCollection | null,
) {
  if (!on) {
    if (map.getLayer(PUBLIC_LAND_LINE_ID)) map.removeLayer(PUBLIC_LAND_LINE_ID);
    if (map.getLayer(PUBLIC_LAND_FILL_ID)) map.removeLayer(PUBLIC_LAND_FILL_ID);
    if (map.getSource(PUBLIC_LAND_SOURCE_ID)) map.removeSource(PUBLIC_LAND_SOURCE_ID);
    return;
  }
  const source = map.getSource(PUBLIC_LAND_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data ?? EMPTY_COLLECTION);
  } else {
    map.addSource(PUBLIC_LAND_SOURCE_ID, {
      type: "geojson",
      data: data ?? EMPTY_COLLECTION,
      attribution:
        '<a href="https://www.usgs.gov/programs/gap-analysis-project/science/pad-us-data-overview" target="_blank" rel="noopener">USGS PAD-US</a>',
    });
  }
  const before = map.getLayer(`${REGION_SOURCE_ID}-fill`) ? `${REGION_SOURCE_ID}-fill` : undefined;
  if (!map.getLayer(PUBLIC_LAND_FILL_ID)) {
    map.addLayer(
      {
        id: PUBLIC_LAND_FILL_ID,
        type: "fill",
        source: PUBLIC_LAND_SOURCE_ID,
        minzoom: PUBLIC_LAND_MIN_ZOOM,
        paint: {
          "fill-color": PUBLIC_LAND_COLOR as unknown as maplibregl.ExpressionSpecification,
          "fill-opacity": PUBLIC_LAND_FILL_OPACITY as unknown as maplibregl.ExpressionSpecification,
        },
      },
      before,
    );
  }
  if (!map.getLayer(PUBLIC_LAND_LINE_ID)) {
    map.addLayer(
      {
        id: PUBLIC_LAND_LINE_ID,
        type: "line",
        source: PUBLIC_LAND_SOURCE_ID,
        minzoom: PUBLIC_LAND_MIN_ZOOM,
        paint: {
          "line-color": PUBLIC_LAND_COLOR as unknown as maplibregl.ExpressionSpecification,
          "line-width": 1.5,
          "line-opacity": 0.9,
        },
      },
      before,
    );
  }
}

const SWIPE_SOURCE_ID = "lidar-swipe-bare-earth";
const SWIPE_LAYER_ID = `${SWIPE_SOURCE_ID}-layer`;
const BARE_EARTH_RASTER_FUNCTION =
  LIDAR_OVERLAYS.find((overlay) => overlay.id === "hillshade")?.rasterFunction ??
  "Hillshade Multidirectional";

/** Full-strength bare-earth hillshade for the right side of the swipe. */
function applySwipeLayer(map: maplibregl.Map, on: boolean) {
  if (!on) {
    if (map.getLayer(SWIPE_LAYER_ID)) map.removeLayer(SWIPE_LAYER_ID);
    if (map.getSource(SWIPE_SOURCE_ID)) map.removeSource(SWIPE_SOURCE_ID);
    return;
  }
  if (!map.getSource(SWIPE_SOURCE_ID)) {
    map.addSource(SWIPE_SOURCE_ID, {
      type: "raster",
      tiles: [lidarTileUrl(BARE_EARTH_RASTER_FUNCTION)],
      tileSize: 256,
      bounds: US_3DEP_BOUNDS,
      minzoom: 6,
      maxzoom: 17,
      attribution: USGS_ATTRIBUTION,
    });
  }
  if (!map.getLayer(SWIPE_LAYER_ID)) {
    const before = map.getLayer(`${REGION_SOURCE_ID}-fill`)
      ? `${REGION_SOURCE_ID}-fill`
      : undefined;
    map.addLayer(
      {
        id: SWIPE_LAYER_ID,
        type: "raster",
        source: SWIPE_SOURCE_ID,
        minzoom: 6,
        paint: { "raster-opacity": 1, "raster-fade-duration": 150 },
      },
      before,
    );
  }
}

function applyRegion(map: maplibregl.Map, region: RegionSelection) {
  if (map.getLayer(`${REGION_SOURCE_ID}-fill`)) map.removeLayer(`${REGION_SOURCE_ID}-fill`);
  if (map.getLayer(`${REGION_SOURCE_ID}-line`)) map.removeLayer(`${REGION_SOURCE_ID}-line`);
  if (map.getSource(REGION_SOURCE_ID)) map.removeSource(REGION_SOURCE_ID);

  if (region.polygon.length < 3) return;

  const coords = region.polygon.map((c) => [c.lng, c.lat]);
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) coords.push(first);

  map.addSource(REGION_SOURCE_ID, {
    type: "geojson",
    data: {
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [coords] },
    },
  });
  map.addLayer({
    id: `${REGION_SOURCE_ID}-fill`,
    type: "fill",
    source: REGION_SOURCE_ID,
    paint: { "fill-color": "#00e5ff", "fill-opacity": 0.07 },
  });
  map.addLayer({
    id: `${REGION_SOURCE_ID}-line`,
    type: "line",
    source: REGION_SOURCE_ID,
    paint: { "line-color": "#00e5ff", "line-width": 1.5, "line-opacity": 0.6 },
  });
}

export function MapLibreMap({
  selectedPoint,
  selectedRegion,
  globeViewMode,
  spotSurvey = null,
  onRetrySurvey,
  spotSlopeDegrees = null,
  userFix = null,
  forestSwipe,
  onPointSelect,
}: MapLibreMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const userFixRef = useRef<UserFix | null>(null);
  const selectedPointRef = useRef(selectedPoint);
  selectedPointRef.current = selectedPoint;
  const onPointSelectRef = useRef(onPointSelect);
  const overlaysRef = useRef<LidarOverlayId[]>(DEFAULT_OVERLAYS);
  const regionRef = useRef(selectedRegion);
  const selectOnNextFixRef = useRef(false);
  const swipeContainerRef = useRef<HTMLDivElement | null>(null);
  const swipeMapRef = useRef<maplibregl.Map | null>(null);
  const swipeOnRef = useRef(false);
  /** The part of the map the side panels leave open. */
  const openMapRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const swipePercentRef = useRef(SWIPE_DEFAULT);
  const publicLandOnRef = useRef(false);
  const publicLandDataRef = useRef<GeoJSON.FeatureCollection | null>(null);
  const publicLandFetchRef = useRef<{ bbox: Bbox; zoom: number; truncated: boolean } | null>(null);
  const publicLandAbortRef = useRef<AbortController | null>(null);
  const publicLandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const walkingOnRef = useRef(false);
  const walkingDataRef = useRef<GeoJSON.FeatureCollection | null>(null);

  const [overlays, setOverlays] = useState<LidarOverlayId[]>(DEFAULT_OVERLAYS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [swipeOn, setSwipeOn] = useState(false);
  const [swipePercent, setSwipePercent] = useState(SWIPE_DEFAULT);
  const [zoom, setZoom] = useState(12);
  const [publicLandOn, setPublicLandOn] = useState(false);
  const [publicLandState, setPublicLandState] = useState<PublicLandState>("idle");
  const [walkingOn, setWalkingOn] = useState(false);
  const [terrainOn, setTerrainOn] = useState(false);

  onPointSelectRef.current = onPointSelect;
  regionRef.current = selectedRegion;

  // Restore the last overlay choice after mount, to avoid an SSR mismatch.
  useEffect(() => {
    setOverlays(readStoredOverlays());
    try {
      setPublicLandOn(window.localStorage.getItem(PUBLIC_LAND_STORAGE_KEY) === "on");
      setWalkingOn(window.localStorage.getItem(WALKING_STORAGE_KEY) === "on");
    } catch {
      // Storage blocked: start with the layer off.
    }
  }, []);

  // Fetch PAD-US shapes for the view, reusing the last result when it still covers it.
  const refreshPublicLand = useCallback(() => {
    const map = mapRef.current;
    if (!map || !publicLandOnRef.current) return;
    const zoomNow = map.getZoom();
    if (zoomNow < PUBLIC_LAND_MIN_ZOOM) {
      setPublicLandState("zoom");
      return;
    }
    const bounds = map.getBounds();
    const view: Bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
    if (!bboxTouchesUs(view)) {
      setPublicLandState("outside");
      return;
    }
    const last = publicLandFetchRef.current;
    if (last && bboxContains(last.bbox, view) && Math.abs(zoomNow - last.zoom) < 1.5) {
      setPublicLandState(last.truncated ? "truncated" : "done");
      return;
    }
    publicLandAbortRef.current?.abort();
    const controller = new AbortController();
    publicLandAbortRef.current = controller;
    const bbox = paddedFetchBbox(view);
    const width = Math.max(map.getContainer().clientWidth, 1);
    setPublicLandState("loading");
    fetchPublicLand(bbox, (view[2] - view[0]) / width, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        publicLandDataRef.current = result.data;
        publicLandFetchRef.current = { bbox, zoom: zoomNow, truncated: result.truncated };
        if (map.isStyleLoaded()) applyPublicLand(map, publicLandOnRef.current, result.data);
        setPublicLandState(result.truncated ? "truncated" : "done");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPublicLandState("failed");
      });
  }, []);

  // Initialize map
  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: basemapStyle(globeViewMode),
      center: [selectedPoint.lng, selectedPoint.lat],
      zoom: 12,
      attributionControl: false,
      // Lighter on phones and weak connections.
      maxTileCacheSize: 400,
      fadeDuration: 150,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");

    const geolocate = new maplibregl.GeolocateControl({
      positionOptions: { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
      trackUserLocation: true,
      showAccuracyCircle: true,
    });
    map.addControl(geolocate, "bottom-right");
    geolocate.on("trackuserlocationstart", () => {
      selectOnNextFixRef.current = true;
      setLocateError(null);
    });
    geolocate.on("geolocate", (event: GeolocationPosition) => {
      if (!selectOnNextFixRef.current) return;
      selectOnNextFixRef.current = false;
      onPointSelectRef.current({
        lat: event.coords.latitude,
        lng: event.coords.longitude,
      });
    });
    geolocate.on("error", (error: GeolocationPositionError) => {
      selectOnNextFixRef.current = false;
      setLocateError(
        error.code === 1
          ? "Location is off for this site. Allow it in your browser settings to use your position."
          : "Couldn't get a GPS fix. Try again with a clearer view of the sky.",
      );
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    map.addControl(new maplibregl.ScaleControl({ unit: "imperial" }), "bottom-left");

    map.on("click", (e) => {
      onPointSelectRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });

    // setStyle() drops custom sources and layers, so re-add them each time.
    map.on("style.load", () => {
      applyRegion(map, regionRef.current);
      applyOverlays(map, overlaysRef.current);
      applySwipeLayer(map, swipeOnRef.current);
      applyPublicLand(map, publicLandOnRef.current, publicLandDataRef.current);
      applyWalkingRings(map, walkingOnRef.current, walkingDataRef.current);
      applyUserAccuracy(map, userFixRef.current);
    });

    map.on("zoomend", () => setZoom(map.getZoom()));
    map.on("moveend", () => {
      if (!publicLandOnRef.current) return;
      if (publicLandTimerRef.current) clearTimeout(publicLandTimerRef.current);
      publicLandTimerRef.current = setTimeout(() => refreshPublicLand(), 300);
    });

    mapRef.current = map;
    return () => {
      if (publicLandTimerRef.current) clearTimeout(publicLandTimerRef.current);
      publicLandAbortRef.current?.abort();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useMapTerrain(mapRef, terrainOn);

  // Sync basemap when the view mode changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(basemapStyle(globeViewMode));
  }, [globeViewMode]);

  // Sync LiDAR overlays.
  useEffect(() => {
    overlaysRef.current = overlays;
    try {
      window.localStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(overlays));
    } catch {
      // Private mode or full storage: the choice just won't persist.
    }
    const map = mapRef.current;
    if (map?.isStyleLoaded()) applyOverlays(map, overlays);
  }, [overlays]);

  // Sync the PAD-US public land layer.
  useEffect(() => {
    publicLandOnRef.current = publicLandOn;
    try {
      window.localStorage.setItem(PUBLIC_LAND_STORAGE_KEY, publicLandOn ? "on" : "off");
    } catch {
      // The choice just won't persist.
    }
    const map = mapRef.current;
    if (!publicLandOn) {
      publicLandAbortRef.current?.abort();
      setPublicLandState("idle");
    }
    if (map?.isStyleLoaded()) applyPublicLand(map, publicLandOn, publicLandDataRef.current);
    if (publicLandOn) refreshPublicLand();
  }, [publicLandOn, refreshPublicLand]);

  // Walking-time rings around the selected spot.
  const walkingData = useMemo(
    () => buildWalkingRings({ lat: selectedPoint.lat, lng: selectedPoint.lng }, spotSlopeDegrees),
    [selectedPoint.lat, selectedPoint.lng, spotSlopeDegrees],
  );
  useEffect(() => {
    walkingOnRef.current = walkingOn;
    walkingDataRef.current = walkingData;
    try {
      window.localStorage.setItem(WALKING_STORAGE_KEY, walkingOn ? "on" : "off");
    } catch {
      // The choice just won't persist.
    }
    const map = mapRef.current;
    if (map?.isStyleLoaded()) applyWalkingRings(map, walkingOn, walkingData);
  }, [walkingOn, walkingData]);

  // Forest vs bare-earth swipe: a second, non-interactive map shows satellite
  // imagery left of the divider, and follows the main map's camera.
  useEffect(() => {
    swipeOnRef.current = swipeOn;
    const map = mapRef.current;
    if (map?.isStyleLoaded()) applySwipeLayer(map, swipeOn);
    if (!swipeOn || !map) return;

    // Sit just above the main canvas, so markers and controls stay on top.
    const holder = document.createElement("div");
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText = "position:absolute;inset:0;pointer-events:none;";
    holder.style.clipPath = forestClipPath(swipePercentRef.current);
    const canvas = map.getCanvas();
    canvas.parentElement?.insertBefore(holder, canvas.nextSibling);
    swipeContainerRef.current = holder;

    const forest = new maplibregl.Map({
      container: holder,
      style: basemapStyle("satellite"),
      center: map.getCenter(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      interactive: false,
      attributionControl: false,
      maxTileCacheSize: 200,
      fadeDuration: 150,
    });
    swipeMapRef.current = forest;

    const follow = () => {
      forest.jumpTo({
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      });
    };
    const resize = () => forest.resize();
    map.on("move", follow);
    map.on("resize", resize);

    return () => {
      map.off("move", follow);
      map.off("resize", resize);
      forest.remove();
      holder.remove();
      swipeMapRef.current = null;
      swipeContainerRef.current = null;
    };
  }, [swipeOn]);

  useEffect(() => {
    swipePercentRef.current = swipePercent;
    if (swipeContainerRef.current) {
      swipeContainerRef.current.style.clipPath = forestClipPath(swipePercent);
    }
  }, [swipePercent]);

  useEffect(() => {
    if (forestSwipe === undefined) return;
    setSwipeOn(forestSwipe);
    if (forestSwipe) {
      setTerrainOn(false);
      setPanelOpen(false);
    }
  }, [forestSwipe]);

  const moveDivider = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSwipePercent(swipePercentFromPointer(clientX, rect, openMapRef.current?.getBoundingClientRect()));
  }, []);

  // Sync selected point marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markerRef.current?.remove();

    const el = document.createElement("div");
    el.style.cssText = `
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: var(--accent, #00e5ff);
      border: 2px solid white;
      box-shadow: 0 2px 6px rgba(0,0,0,0.4);
    `;

    markerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([selectedPoint.lng, selectedPoint.lat])
      .addTo(map);
    // The phone's sheet covers the lower half when it opens, so aim higher there.
    const phone = window.matchMedia?.("(max-width: 1023px)").matches === true;
    map.easeTo({
      center: [selectedPoint.lng, selectedPoint.lat],
      offset: [0, phone ? -phoneSpotLift(map.getContainer().clientHeight) : 0],
      duration: 400,
    });
  }, [selectedPoint.lat, selectedPoint.lng]);

  // Live position dot and accuracy circle while the phone follows the user.
  useEffect(() => {
    userFixRef.current = userFix;
    const map = mapRef.current;
    if (!map) return;
    if (map.isStyleLoaded()) applyUserAccuracy(map, userFix);
    if (!userFix) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }
    if (!userMarkerRef.current) {
      const el = document.createElement("div");
      el.className = "geosight-user-dot";
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", "Your position");
      userMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([userFix.lng, userFix.lat])
        .addTo(map);
      // Following starts: if the person is off the map, zoom out until both
      // they and their spot are on it.
      const spot = selectedPointRef.current;
      const here: [number, number] = [userFix.lng, userFix.lat];
      if (distanceKm(userFix, spot) > 0.03 && !map.getBounds().contains(here)) {
        map.fitBounds(new maplibregl.LngLatBounds([spot.lng, spot.lat], [spot.lng, spot.lat]).extend(here), {
          padding: phoneMapPadding(map.getContainer().clientHeight),
          bearing: map.getBearing(),
          maxZoom: map.getZoom(),
          duration: 600,
        });
      }
    } else {
      userMarkerRef.current.setLngLat([userFix.lng, userFix.lat]);
    }
  }, [userFix]);

  useEffect(
    () => () => {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
    },
    [],
  );

  // Sync region polygon.
  useEffect(() => {
    const map = mapRef.current;
    if (map?.isStyleLoaded()) applyRegion(map, selectedRegion);
  }, [selectedRegion]);

  const getMap = useCallback(() => mapRef.current, []);

  const toggleOverlay = useCallback((id: LidarOverlayId) => {
    setOverlays((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }, []);

  const insideUs = isInOrNearUs(selectedPoint.lat, selectedPoint.lng);
  const swipeNeedsZoom = swipeOn && zoom < 6;
  const anyOverlay = overlays.length > 0;
  const layerCount =
    overlays.length + (publicLandOn ? 1 : 0) + (walkingOn ? 1 : 0) + (terrainOn ? 1 : 0);
  const publicLandStatus: Record<PublicLandState, string | null> = {
    idle: null,
    loading: "Loading boundaries…",
    done: null,
    truncated: "Some boundaries were left out here. Zoom in to see them all.",
    zoom: "Zoom in closer to see boundaries.",
    outside: "Public land boundaries cover the US for now.",
    failed: "Couldn't load boundaries right now.",
  };

  return (
    <div className="geosight-map relative h-full w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="2D map view"
        role="application"
      />

      {swipeOn ? (
        <>
          <div
            className="absolute inset-y-0 z-[2] w-0"
            style={{ left: `${swipePercent}%` }}
          >
            <div className="pointer-events-none absolute inset-y-0 -left-px w-0.5 bg-white/90 shadow-[0_0_6px_rgba(0,0,0,0.6)]" />
            <div
              role="slider"
              tabIndex={0}
              aria-label="Forest vs bare earth divider"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(swipePercent)}
              aria-valuetext={`${Math.round(swipePercent)}% satellite imagery`}
              onPointerDown={(event) => {
                draggingRef.current = true;
                event.currentTarget.setPointerCapture(event.pointerId);
                event.preventDefault();
              }}
              onPointerMove={(event) => {
                if (draggingRef.current) moveDivider(event.clientX);
              }}
              onPointerUp={(event) => {
                draggingRef.current = false;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
              onKeyDown={(event) => {
                const next = swipeFromKey(event.key, swipePercent);
                if (next === null) return;
                event.preventDefault();
                setSwipePercent(next);
              }}
              className="absolute top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 touch-none cursor-ew-resize items-center justify-center rounded-full border-2 border-white bg-black/60 text-lg text-white shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            >
              <span aria-hidden="true">⇆</span>
            </div>
          </div>
          <div ref={openMapRef} className="pointer-events-none absolute inset-x-3 top-20 z-[3] flex justify-between lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:top-32 lg:pl-40 text-xs font-semibold text-white">
            <span className="rounded-full bg-black/60 px-3 py-1">Forest (satellite)</span>
            <span className="rounded-full bg-black/60 px-3 py-1">Bare earth (3DEP LiDAR)</span>
          </div>
          <div className="absolute inset-x-0 top-28 z-[3] flex justify-center px-3 lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:top-40 lg:pl-40 lg:pr-0">
            <div className="flex items-center gap-2 rounded-full bg-black/65 py-1 pl-3 pr-1 text-xs text-white">
              <span>
                {swipeNeedsZoom
                  ? "Zoom in past county level to see bare earth."
                  : !insideUs
                    ? "Bare earth covers the US for now."
                    : spotSurvey
                      ? `Your spot: ${spotSurvey}.`
                      : "1 m LiDAR where flown, otherwise about 10 m."}
              </span>
              {onRetrySurvey && insideUs && !swipeNeedsZoom ? (
                <button
                  type="button"
                  onClick={onRetrySurvey}
                  className="min-h-11 rounded-full bg-white/15 px-4 font-semibold"
                >
                  Try again
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSwipeOn(false)}
                className="min-h-11 rounded-full bg-white/15 px-4 font-semibold"
              >
                Exit swipe
              </button>
            </div>
          </div>
        </>
      ) : null}

      <div
        className={cn(
          "pointer-events-none absolute right-3 top-32 z-20 flex flex-col items-end gap-2 lg:right-[var(--map-right)] lg:top-16",
          panelOpen && "lg:z-[31]",
        )}
      >
        <button
          type="button"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
          aria-controls="lidar-layer-panel"
          className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-[color:var(--border-soft)] bg-[var(--surface-panel)] px-4 text-sm font-semibold text-[var(--foreground)] shadow-lg backdrop-blur"
        >
          Map layers
          {layerCount > 0 ? (
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs text-[var(--accent-text)]">
              {layerCount}
            </span>
          ) : null}
        </button>

        {panelOpen ? (
          <div
            id="lidar-layer-panel"
            className="pointer-events-auto max-h-[calc(100dvh-12rem)] lg:max-h-[calc(100dvh-20rem-var(--map-tour-card))] w-[min(18rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-[color:var(--border-soft)] bg-[var(--surface-panel)] p-3 text-sm text-[var(--foreground)] shadow-xl backdrop-blur"
          >
            <ul className="space-y-1">
              {LIDAR_OVERLAYS.map((overlay) => (
                <li key={overlay.id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-[var(--surface-soft)]">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-text)]"
                      checked={overlays.includes(overlay.id)}
                      onChange={() => toggleOverlay(overlay.id)}
                    />
                    <span>
                      <span className="block font-medium">{overlay.label}</span>
                      <span className="block text-xs text-[var(--muted-foreground)]">
                        {overlay.description}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => {
                setSwipeOn((on) => !on);
                // The swipe's second map stays flat, so it can't line up with tilted terrain.
                setTerrainOn(false);
                setPanelOpen(false);
              }}
              aria-pressed={swipeOn}
              className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[color:var(--border-soft)] px-3 py-2 text-left hover:bg-[var(--surface-soft)]"
            >
              <span>
                <span className="block font-medium">Forest vs bare earth</span>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  Drag a divider between satellite imagery and the ground under the trees.
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-[var(--accent-text)]">
                {swipeOn ? "On" : "Off"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTerrainOn((on) => !on);
                setSwipeOn(false);
                setPanelOpen(false);
              }}
              aria-pressed={terrainOn}
              className="mt-2 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-[color:var(--border-soft)] px-3 py-2 text-left hover:bg-[var(--surface-soft)]"
            >
              <span>
                <span className="block font-medium">3D terrain</span>
                <span className="block text-xs text-[var(--muted-foreground)]">
                  Tilt the map to see ridges and valleys in 3D. Drag with two fingers, or right-drag, to look around.
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold text-[var(--accent-text)]">
                {terrainOn ? "On" : "Off"}
              </span>
            </button>
            <p className="mt-2 border-t border-[color:var(--border-soft)] pt-2 text-xs text-[var(--muted-foreground)]">
              {spotSurvey && insideUs ? (
                <span className="mb-1 block font-semibold text-[var(--foreground)]">
                  Your spot: {spotSurvey}.
                </span>
              ) : null}
              {onRetrySurvey && insideUs ? (
                <button
                  type="button"
                  onClick={onRetrySurvey}
                  className="mb-1 block min-h-11 rounded-full border border-[color:var(--border-soft)] px-4 font-semibold text-[var(--foreground)]"
                >
                  Try again
                </button>
              ) : null}
              {LIDAR_SOURCE_NOTE} They show once you zoom in past county level.
            </p>
            <div className="mt-2 border-t border-[color:var(--border-soft)] pt-2">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-[var(--surface-soft)]">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-text)]"
                  checked={publicLandOn}
                  onChange={() => setPublicLandOn((on) => !on)}
                />
                <span>
                  <span className="block font-medium">Public land (PAD-US)</span>
                  <span className="block text-xs text-[var(--muted-foreground)]">
                    Who manages the land, from USGS PAD-US. Fainter shapes are closed to the public.
                  </span>
                </span>
              </label>
              {publicLandOn ? (
                <div className="px-2 pb-1 text-xs">
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
                    {PUBLIC_LAND_LEGEND.map((item) => (
                      <li key={item.label} className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 shrink-0 rounded-sm border"
                          style={{ backgroundColor: `${item.color}55`, borderColor: item.color }}
                        />
                        <span>{item.label}</span>
                      </li>
                    ))}
                  </ul>
                  {publicLandStatus[publicLandState] ? (
                    <p role="status" className="mt-1 font-semibold text-[var(--foreground)]">
                      {publicLandStatus[publicLandState]}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[var(--muted-foreground)]">{PUBLIC_LAND_NOTE}</p>
                </div>
              ) : null}
            </div>
            <div className="mt-2 border-t border-[color:var(--border-soft)] pt-2">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-[var(--surface-soft)]">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent-text)]"
                  checked={walkingOn}
                  onChange={() => setWalkingOn((on) => !on)}
                />
                <span>
                  <span className="block font-medium">Walking time</span>
                  <span className="block text-xs text-[var(--muted-foreground)]">
                    Rings for how far you could walk from your spot in 15, 30 and 60 minutes.
                  </span>
                </span>
              </label>
              {walkingOn ? (
                <div className="px-2 pb-1 text-xs">
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 font-semibold text-[var(--foreground)]">
                    {walkingRingLabels(spotSlopeDegrees).map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[var(--muted-foreground)]">{describeWalkingPace(spotSlopeDegrees)}</p>
                </div>
              ) : null}
            </div>
            <OfflineAreaSaver getMap={getMap} center={selectedPoint} />
          </div>
        ) : null}
      </div>

      <div className="geosight-map-footer pointer-events-none absolute inset-x-0 bottom-9 z-10 flex justify-center px-20 lg:bottom-[calc(var(--map-floor)+7.5rem)] lg:left-[var(--map-left)] lg:right-[var(--map-right)] lg:pl-0 lg:pr-16">
        <p className="rounded-full bg-black/70 px-3 py-1 text-center text-xs leading-tight text-white">
          {anyOverlay && !insideUs ? "LiDAR layers cover the US for now. " : null}
          {anyOverlay && insideUs && spotSurvey ? `${spotSurvey}. ` : null}
          {NOT_FOR_NAVIGATION_NOTE}
        </p>
      </div>

      {locateError ? (
        <div
          role="alert"
          className="absolute inset-x-3 top-20 z-30 lg:left-[var(--map-left)] lg:right-[var(--map-right)] mx-auto max-w-sm rounded-xl bg-[var(--surface-panel)] p-3 text-sm text-[var(--foreground)] shadow-xl"
        >
          <div className="flex items-start gap-3">
            <p className="flex-1">{locateError}</p>
            <button
              type="button"
              onClick={() => setLocateError(null)}
              className="min-h-11 min-w-11 rounded-lg text-[var(--muted-foreground)]"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
