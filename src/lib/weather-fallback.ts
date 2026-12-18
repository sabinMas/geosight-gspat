import { fetchClimateSnapshot } from "@/lib/open-meteo";
import { Coordinates, GeodataResult } from "@/types";

type ClimateSnapshot = Awaited<ReturnType<typeof fetchClimateSnapshot>>;

/**
 * Open-Meteo limits requests per address, and our servers share addresses with
 * many other sites, so the server sometimes comes back with no weather at all.
 * A phone in the field has its own address, so it can ask Open-Meteo itself,
 * and in the US the National Weather Service after that.
 */
export function needsDeviceWeather(geodata: GeodataResult | null | undefined) {
  if (!geodata) {
    return false;
  }
  return geodata.weatherForecast.length === 0 && geodata.climate.currentTempC === null;
}

export function mergeDeviceWeather(geodata: GeodataResult, snapshot: ClimateSnapshot): GeodataResult {
  if (snapshot.forecast.length === 0 && snapshot.climate.currentTempC === null) {
    return geodata;
  }

  return {
    ...geodata,
    climate: {
      ...snapshot.climate,
      airQualityIndex: snapshot.climate.airQualityIndex ?? geodata.climate.airQualityIndex,
    },
    weatherForecast: snapshot.forecast,
    sources: {
      ...geodata.sources,
      climate: {
        ...geodata.sources.climate,
        status: "live",
        provider:
          snapshot.provider === "National Weather Service" ? "National Weather Service (backup)" : "Open-Meteo",
        freshness: "Fetched from this device",
        lastUpdated: new Date().toISOString(),
      },
    },
  };
}

export async function fetchDeviceWeather(center: Coordinates): Promise<ClimateSnapshot> {
  const snapshot = await fetchClimateSnapshot(center);
  if (snapshot.forecast.length === 0 && snapshot.climate.currentTempC === null) {
    throw new Error("No weather service returned a forecast for this point.");
  }
  return snapshot;
}
