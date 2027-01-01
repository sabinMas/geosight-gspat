import type { GeodataResult } from "@/types";
import { ACTIVE_FIRE_RADIUS_KM, describeHeatSpots } from "@/lib/fire-detections";
import { formatDistance, formatHeight, unitsFor } from "@/lib/units";
import {
  ALERTS_OUTSIDE,
  ALERTS_UNCHECKED,
  alertHeadline,
  checkWeatherAlerts,
  weatherConcerns,
} from "@/lib/weather-watch";

export interface FitSignal {
  label: string;
  verdict: string;
  detail: string;
  tone: "positive" | "neutral" | "watch";
}

export interface OutdoorFit {
  verdict: string;
  signals: FitSignal[];
  /** Checks that had no answer, in plain words. */
  unchecked: string[];
}

/** Around 8,000 ft, where some people start to feel the altitude. */
const HIGH_ALTITUDE_M = 2400;

export function buildOutdoorFit(geodata: GeodataResult, now: Date = new Date()): OutdoorFit {
  const signals: FitSignal[] = [];
  const unchecked: string[] = [];
  const units = unitsFor(geodata.coordinates);
  const { elevationMeters, climate, hazards, amenities, nearestWaterBody, floodZone } = geodata;

  // Weather alerts come first, and decide the verdict.
  const alerts = checkWeatherAlerts(geodata, now);
  if (alerts.state === "active") {
    signals.push({
      label: "Weather alert",
      verdict: alertHeadline(alerts.alerts),
      detail: alerts.alerts[0].headline?.trim() || "From the National Weather Service. Read it before you go.",
      tone: "watch",
    });
  } else if (alerts.state === "unchecked") {
    unchecked.push("weather alerts");
    signals.push({
      label: "Weather alerts",
      verdict: "Couldn't check weather alerts",
      detail: ALERTS_UNCHECKED,
      tone: "watch",
    });
  }

  const concerns = weatherConcerns(geodata);
  if (concerns === null) {
    unchecked.push("the forecast");
  } else if (concerns.length > 0) {
    signals.push({
      label: "Weather",
      verdict: concerns[0],
      detail: concerns.length > 1 ? `Also: ${concerns.slice(1).join(". ")}.` : "In the next 3 days of forecast.",
      tone: "watch",
    });
  } else {
    signals.push({
      label: "Weather",
      verdict: "No storms in the forecast",
      detail: `No heavy rain, extreme temperatures or strong wind in the next 3 days either.${
        alerts.state === "none"
          ? " No National Weather Service alerts."
          : alerts.state === "outside"
            ? ` ${ALERTS_OUTSIDE}`
            : ""
      }`,
      tone: "positive",
    });
  }

  const slope = geodata.terrainDerivatives?.slopeDegrees ?? null;
  if (slope === null) {
    unchecked.push("how steep it is");
  } else {
    const degrees = Math.round(slope);
    signals.push({
      label: "Slope",
      verdict:
        slope < 5
          ? "Flat or gentle ground"
          : slope < 15
            ? "Some slope"
            : slope < 25
              ? "Steep ground"
              : "Very steep ground",
      detail: `About ${degrees}° right at this spot. The ground around it can be different.`,
      tone: slope < 15 ? "positive" : slope < 25 ? "neutral" : "watch",
    });
  }

  if (elevationMeters === null) {
    unchecked.push("elevation");
  } else {
    const height = formatHeight(elevationMeters, units);
    const high = elevationMeters >= HIGH_ALTITUDE_M;
    signals.push({
      label: "Elevation",
      verdict: high ? "High elevation, plan accordingly" : height,
      detail: high
        ? `${height}. Altitude can affect exertion and weather.`
        : "Low enough that altitude itself shouldn't bother most people.",
      tone: high ? "watch" : "neutral",
    });
  }

  if (nearestWaterBody.distanceKm === null) {
    unchecked.push("water nearby");
  } else {
    const dist = nearestWaterBody.distanceKm;
    signals.push({
      label: "Water nearby",
      verdict: dist < 1 ? "Water very close" : dist < 5 ? "Water within reach" : "Water is distant",
      detail:
        dist < 1
          ? `${nearestWaterBody.name} is ${formatDistance(dist, units)} away. Useful for camping or scouting.`
          : dist < 5
            ? `${nearestWaterBody.name} is about ${formatDistance(dist, units)} away.`
            : `Nearest water (${nearestWaterBody.name}) is ${formatDistance(dist, units)} away, so carry enough.`,
      tone: dist < 5 ? "positive" : "neutral",
    });
  }

  if (amenities.trailheadCount === null) {
    unchecked.push("trailheads");
  } else {
    const count = amenities.trailheadCount;
    signals.push({
      label: "Trail access",
      verdict:
        count === 0
          ? "No trailheads mapped nearby"
          : count === 1
            ? "One trailhead nearby"
            : `${count} trailheads nearby`,
      detail:
        count === 0
          ? "No marked trailheads found within the search radius. May be off-trail only."
          : `${count} mapped trailhead${count === 1 ? "" : "s"} within the area.`,
      tone: count > 0 ? "positive" : "neutral",
    });
  }

  const heatSpots = describeHeatSpots(hazards, units === "us" ? "mi" : "km");
  if (heatSpots === null) {
    unchecked.push("fires nearby");
  } else if (heatSpots.count > 0) {
    signals.push({
      label: "Fires nearby",
      verdict: `${heatSpots.value} satellite heat spot${heatSpots.value === "1" ? "" : "s"} within ${units === "us" ? "about 30 mi" : `${ACTIVE_FIRE_RADIUS_KM} km`}`,
      detail: `${heatSpots.sentence} Check local fire maps before heading out.`,
      tone: "watch",
    });
  }

  if (climate.airQualityIndex === null) {
    unchecked.push("air quality");
  } else {
    const aqi = climate.airQualityIndex;
    signals.push({
      label: "Air quality",
      verdict: aqi <= 50 ? "Good air quality" : aqi <= 100 ? "Moderate air quality" : "Poor air quality, consider timing",
      detail:
        aqi <= 50
          ? "Clean air for hard exercise."
          : aqi <= 100
            ? "Acceptable for most people. Sensitive groups may want to limit long exertion."
            : `AQI ${Math.round(aqi)}. Limit prolonged outdoor exertion today.`,
      tone: aqi <= 50 ? "positive" : aqi <= 100 ? "neutral" : "watch",
    });
  }

  if (floodZone?.isSpecialFloodHazard) {
    signals.push({
      label: "Flood zone",
      verdict: `${floodZone.label}: high-risk flood area`,
      detail: "This location is inside a Special Flood Hazard Area. Avoid after heavy rain.",
      tone: "watch",
    });
  }

  const watchCount = signals.filter((signal) => signal.tone === "watch").length;
  const positiveCount = signals.filter((signal) => signal.tone === "positive").length;
  const verdict =
    alerts.state === "active"
      ? `${alertHeadline(alerts.alerts)}. Read it before you go`
      : alerts.state === "unchecked"
        ? "Weather alerts couldn't be checked, so look at those first"
        : concerns === null
          ? "The forecast couldn't be checked, so look at that first"
          : watchCount >= 2
            ? "Some concerns, check the details below"
            : watchCount === 1
              ? "One thing to check before you go"
              : positiveCount >= 3 && alerts.state === "none"
                ? "Looks good for outdoor use"
                : "Reasonable outdoor potential";

  return { verdict, signals, unchecked };
}
