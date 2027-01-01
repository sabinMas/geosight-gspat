import type { GeodataResult, NwsAlertItem } from "@/types";
import { formatSpotClock } from "@/lib/daylight";
import { checkWeatherAlerts } from "@/lib/weather-watch";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Minutes ahead of UTC written at the end of an NWS time, like "-08:00". */
function writtenOffset(iso: string): number | null {
  const match = /([+-])(\d{2}):(\d{2})$/.exec(iso);
  if (!match) return null;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
}

/**
 * "Fri 4:00 PM". NWS writes times in the spot's own time zone, so the clock is
 * the spot's. When the reader's clock is different, it says so.
 */
export function formatAlertClock(
  iso: string | null | undefined,
  deviceOffset: (at: Date) => number = (at) => -at.getTimezoneOffset(),
): string | null {
  const at = new Date(iso ?? "");
  if (!iso || Number.isNaN(at.getTime())) return null;
  const offset = writtenOffset(iso);
  if (!offset) {
    // UTC, or no zone written: the spot's zone isn't known, so use the reader's.
    return `${at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })} your time`;
  }
  const weekday = WEEKDAYS[new Date(at.getTime() + offset * 60_000).getUTCDay()];
  const clock = `${weekday} ${formatSpotClock(iso)}`;
  return deviceOffset(at) === offset ? clock : `${clock} at the spot`;
}

/** NWS announces watches and storms ahead of time. Without an onset, treat it as on now. */
export function startsLater(alert: NwsAlertItem, now: Date): boolean {
  return Date.parse(alert.onset ?? "") > now.getTime();
}

/** "in effect until Fri 4:00 PM" or "starts Thu 10:00 PM, until Fri 4:00 PM" */
export function describeAlertTiming(alert: NwsAlertItem, now: Date = new Date()): string {
  // "expires" is only when this message lapses, and can come before a later start.
  const later = startsLater(alert, now);
  const end = formatAlertClock(later ? alert.ends : (alert.ends ?? alert.expires));
  const until = end ? ` until ${end}` : "";
  return later ? `starts ${formatAlertClock(alert.onset)}${until ? `,${until}` : ""}` : `in effect${until}`;
}

/** "2:14 PM" on the reader's clock, with the day when it isn't today. */
function checkedClock(iso: string | null | undefined, now: Date): string | null {
  const at = new Date(iso ?? "");
  if (!iso || Number.isNaN(at.getTime())) return null;
  const clock = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === now.toDateString()
    ? clock
    : `${at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${clock}`;
}

export type AlertLine =
  | { kind: "active"; event: string; timing: string; others: string | null; checked: string }
  | { kind: "none" | "unchecked"; text: string };

/** The alert line at the top of the phone brief. Null outside the US, where there is nothing to check. */
export function describeAlertLine(geodata: GeodataResult, now: Date = new Date()): AlertLine | null {
  const check = checkWeatherAlerts(geodata, now);
  const source = geodata.sources?.weatherAlerts;
  const asOf = geodata.weatherAlerts ? checkedClock(source?.lastUpdated, now) : null;
  if (check.state === "outside") return null;
  if (check.state === "active") {
    const [first, ...rest] = check.alerts;
    return {
      kind: "active",
      event: first.event,
      timing: describeAlertTiming(first, now),
      others:
        rest.length > 0
          ? `Also: ${rest
              .slice(0, 3)
              .map((alert) => `${alert.event}${startsLater(alert, now) ? ` (${describeAlertTiming(alert, now)})` : ""}`)
              .join(", ")}${rest.length > 3 ? `, and ${rest.length - 3} more` : ""}.`
          : null,
      checked: `National Weather Service${asOf ? `, as of ${asOf}` : ""}.${
        source?.status === "limited" ? " Couldn't check again just now." : ""
      }`,
    };
  }
  if (check.state === "none") {
    return { kind: "none", text: `No National Weather Service alerts${asOf ? ` as of ${asOf}` : " right now"}.` };
  }
  return {
    kind: "unchecked",
    text: `Couldn't check National Weather Service alerts just now.${
      asOf ? ` There were none as of ${asOf}.` : ""
    } Check weather.gov before you head out.`,
  };
}
