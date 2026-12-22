"use client";

import { useEffect } from "react";
import type maplibregl from "maplibre-gl";
import {
  MAP_TERRAIN_EXAGGERATION,
  MAP_TERRAIN_PITCH,
  MAP_TERRAIN_SOURCE,
  MAP_TERRAIN_SOURCE_ID,
} from "@/lib/map-terrain";

function applyTerrain(map: maplibregl.Map, on: boolean) {
  if (on) {
    if (!map.getSource(MAP_TERRAIN_SOURCE_ID)) map.addSource(MAP_TERRAIN_SOURCE_ID, MAP_TERRAIN_SOURCE);
    map.setTerrain({ source: MAP_TERRAIN_SOURCE_ID, exaggeration: MAP_TERRAIN_EXAGGERATION });
  } else {
    if (map.getTerrain()) map.setTerrain(null);
    if (map.getSource(MAP_TERRAIN_SOURCE_ID)) map.removeSource(MAP_TERRAIN_SOURCE_ID);
  }
}

/**
 * Raises the 2D map's ground into 3D and tilts the camera when on, and lays it
 * flat again when off. A basemap switch drops every source, so the terrain is
 * put back after each style load.
 */
export function useMapTerrain(mapRef: React.RefObject<maplibregl.Map | null>, on: boolean) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const reapply = () => applyTerrain(map, on);
    if (map.isStyleLoaded()) reapply();
    map.on("style.load", reapply);

    if (on) {
      if (map.getPitch() < 20) map.easeTo({ pitch: MAP_TERRAIN_PITCH, duration: 900 });
    } else if (map.getPitch() > 0) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
    }

    return () => {
      map.off("style.load", reapply);
    };
  }, [mapRef, on]);
}
