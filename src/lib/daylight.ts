import type { WeatherForecastDay } from "@/types";

const LOCAL_TIME = /T(\d{2}):(\d{2})/;

function minutesOfDay(iso: string | null | undefined): number | null {
  const match = iso ? LOCAL_TIME.exec(iso) : null;
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** "2026-12-18T07:52" -> "7:52 AM". The time stays local to the spot. */
export function formatSpotClock(iso: string | null | undefined): string | null {
  const total = minutesOfDay(iso);
  if (total === null) return null;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const suffix = hours < 12 ? "AM" : "PM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** Sunrise, sunset and hours of daylight for one forecast day, in the spot's own time. */
export function describeDaylight(day: WeatherForecastDay | null | undefined): string | null {
  if (!day) return null;
  const rise = formatSpotClock(day.sunrise);
  const set = formatSpotClock(day.sunset);
  if (!rise || !set) return null;
  const start = minutesOfDay(day.sunrise);
  const end = minutesOfDay(day.sunset);
  const length = start !== null && end !== null && end > start ? end - start : null;
  const lengthLabel =
    length !== null ? `, about ${Math.floor(length / 60)} h ${length % 60} min of light` : "";
  return `Sunrise ${rise}, sunset ${set}${lengthLabel}.`;
}
