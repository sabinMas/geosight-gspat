"use client";

import { useEffect, useState } from "react";
import { headingFromOrientation, type OrientationReading } from "@/lib/way-back";

type PermissionRequester = { requestPermission?: () => Promise<"granted" | "denied" | "default"> };

/**
 * iPhones only share the compass after the user allows it, and the ask has to
 * come from a tap. Call this from the tap that starts following the user.
 */
export async function requestCompassPermission(): Promise<boolean> {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return false;
  const requester = DeviceOrientationEvent as unknown as PermissionRequester;
  if (typeof requester.requestPermission !== "function") return true;
  try {
    return (await requester.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

function screenAngle(): number {
  if (typeof window === "undefined") return 0;
  const angle = window.screen?.orientation?.angle;
  return typeof angle === "number" ? angle : 0;
}

/** Which way the top of the phone points, in degrees from north, while active. */
export function useCompassHeading(active: boolean): number | null {
  const [heading, setHeading] = useState<number | null>(null);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      setHeading(null);
      return;
    }
    // Android gives a north-based reading on this event; iPhones give
    // webkitCompassHeading on the plain one.
    const eventName =
      "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
    let last = -1;
    const onOrientation = (event: Event) => {
      const next = headingFromOrientation(event as unknown as OrientationReading, screenAngle());
      if (next === null) return;
      // Skip tiny wobbles so the arrow doesn't re-render constantly.
      if (last >= 0 && Math.abs(((next - last + 540) % 360) - 180) < 2) return;
      last = next;
      setHeading(next);
    };
    window.addEventListener(eventName, onOrientation);
    return () => window.removeEventListener(eventName, onOrientation);
  }, [active]);

  return heading;
}
