"use client";

import { useEffect, useRef } from "react";
import {
  Cartesian3,
  Cartographic,
  HeadingPitchRange,
  Math as CesiumMath,
  Matrix4,
  type Viewer,
} from "cesium";
import type { Coordinates } from "@/types";
import { ORBIT_PITCH_DEGREES, orbitHeadingDegrees, orbitRangeMeters } from "@/lib/orbit";

interface UseOrbitFlyoverProps {
  viewerRef: React.RefObject<Viewer | null>;
  viewerReady: boolean;
  center: Coordinates;
  active: boolean;
  /** Called when the orbit ends on its own: the person grabbed the globe. */
  onStop: () => void;
}

function isViewerUsable(viewer: Viewer | null | undefined): viewer is Viewer {
  return !!viewer && !viewer.isDestroyed();
}

/**
 * Circles the camera around the spot, tilted down at it, until stopped. Any
 * drag, wheel or touch on the globe hands the camera straight back.
 */
export function useOrbitFlyover({ viewerRef, viewerReady, center, active, onStop }: UseOrbitFlyoverProps) {
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!active || !isViewerUsable(viewer) || !viewerReady) return;

    const scene = viewer.scene;
    const ground = scene.globe.getHeight(Cartographic.fromDegrees(center.lng, center.lat)) ?? 0;
    const target = Cartesian3.fromDegrees(center.lng, center.lat, ground);
    const range = orbitRangeMeters(Cartesian3.distance(viewer.camera.positionWC, target));
    const startHeading = CesiumMath.toDegrees(viewer.camera.heading);
    const pitch = CesiumMath.toRadians(ORBIT_PITCH_DEGREES);
    const started = performance.now();
    let stopped = false;

    const tick = () => {
      if (stopped || !isViewerUsable(viewer)) return;
      const heading = orbitHeadingDegrees(startHeading, performance.now() - started);
      viewer.camera.lookAt(target, new HeadingPitchRange(CesiumMath.toRadians(heading), pitch, range));
    };
    const removeTick = scene.preRender.addEventListener(tick);
    // The scene may render only on request; keep frames coming while orbiting.
    const wasRequestMode = scene.requestRenderMode;
    scene.requestRenderMode = false;

    const canvas = scene.canvas;
    const grab = () => {
      if (stopped) return;
      onStopRef.current();
    };
    canvas.addEventListener("pointerdown", grab);
    canvas.addEventListener("wheel", grab, { passive: true });

    return () => {
      stopped = true;
      removeTick();
      canvas.removeEventListener("pointerdown", grab);
      canvas.removeEventListener("wheel", grab);
      if (isViewerUsable(viewer)) {
        viewer.scene.requestRenderMode = wasRequestMode;
        // Release the camera from the spot so normal navigation works again.
        viewer.camera.lookAtTransform(Matrix4.IDENTITY);
        viewer.scene.requestRender();
      }
    };
  }, [viewerRef, viewerReady, active, center.lat, center.lng]);
}
