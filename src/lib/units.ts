import { isInOrNearUs } from "@/lib/us-territory";

/** US units on US ground, metric everywhere else. */
export type UnitSystem = "us" | "metric";

/**
 * Which units a place reads in. Ground just over the border counts as US, so
 * border towns on the US side never turn metric.
 */
export function unitsFor(spot: { lat: number; lng: number } | null | undefined): UnitSystem {
  return spot && isInOrNearUs(spot.lat, spot.lng) ? "us" : "metric";
}

const MILES_PER_KM = 0.621371;
const FEET_PER_M = 3.28084;

export const toTemp = (celsius: number, units: UnitSystem) => (units === "us" ? (celsius * 9) / 5 + 32 : celsius);

export const toRain = (mm: number, units: UnitSystem) => (units === "us" ? mm / 25.4 : mm);

/** 72°F or 22°C. */
export function formatTemp(celsius: number, units: UnitSystem): string {
  return `${Math.round(toTemp(celsius, units))}${units === "us" ? "°F" : "°C"}`;
}

/** Height or depth: 6,224 ft or 1,897 m. */
export function formatHeight(meters: number, units: UnitSystem): string {
  return units === "us"
    ? `${Math.round(meters * FEET_PER_M).toLocaleString("en-US")} ft`
    : `${Math.round(meters).toLocaleString("en-US")} m`;
}

export function formatWind(kph: number, units: UnitSystem): string {
  return units === "us" ? `${Math.round(kph * MILES_PER_KM)} mph` : `${Math.round(kph)} km/h`;
}

/** 300 ft, 0.8 mi, 14 mi, or 90 m, 1.3 km, 22 km. */
export function formatDistance(km: number, units: UnitSystem): string {
  if (units === "us") {
    const mi = km * MILES_PER_KM;
    if (mi < 0.1) return `${Math.round((km * 1000 * FEET_PER_M) / 10) * 10} ft`;
    return `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
  }
  if (km < 0.1) return `${Math.round((km * 1000) / 10) * 10} m`;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** Rain, or snow as water. A little is "a trace", not zero. */
export function formatRain(mm: number, units: UnitSystem): string {
  if (units === "us") {
    const inches = mm / 25.4;
    if (mm > 0 && inches < 0.01) return "a trace";
    return `${inches === 0 ? "0" : inches.toFixed(inches < 1 ? 2 : 1)} in`;
  }
  if (mm > 0 && mm < 0.1) return "a trace";
  return `${Number(mm.toFixed(1))} mm`;
}
