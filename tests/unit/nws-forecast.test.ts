import { fetchNwsSnapshot, isNwsCoordinate, nwsPeriodsToDays, parseNwsWindKph } from "@/lib/nws-forecast";
import { fetchClimateSnapshot } from "@/lib/open-meteo";

const periods = [
  {
    startTime: "2026-12-18T18:00:00-08:00",
    isDaytime: false,
    temperature: 25,
    temperatureUnit: "F",
    windSpeed: "5 to 10 mph",
    shortForecast: "Snow Showers",
    probabilityOfPrecipitation: { value: 80 },
  },
  {
    startTime: "2026-12-19T06:00:00-08:00",
    isDaytime: true,
    temperature: 30,
    temperatureUnit: "F",
    windSpeed: "10 mph",
    shortForecast: "Chance Snow",
    probabilityOfPrecipitation: { value: 40 },
  },
  {
    startTime: "2026-12-19T18:00:00-08:00",
    isDaytime: false,
    temperature: 18,
    temperatureUnit: "F",
    windSpeed: "5 mph",
    shortForecast: "Mostly Cloudy",
    probabilityOfPrecipitation: { value: null },
  },
];

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body, text: async () => "" } as Response;
}

describe("NWS backup forecast", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("covers the US and leaves other places to Open-Meteo", () => {
    expect(isNwsCoordinate({ lat: 46.87, lng: -121.52 })).toBe(true);
    expect(isNwsCoordinate({ lat: 61.2, lng: -149.9 })).toBe(true);
    expect(isNwsCoordinate({ lat: 51.5, lng: -0.1 })).toBe(false);
  });

  it("reads the top wind speed from NWS text", () => {
    expect(parseNwsWindKph("5 to 10 mph")).toBeCloseTo(16.1, 1);
    expect(parseNwsWindKph("10 mph")).toBeCloseTo(16.1, 1);
    expect(parseNwsWindKph("")).toBeNull();
    expect(parseNwsWindKph(null)).toBeNull();
  });

  it("pairs day and night periods into one day each", () => {
    const days = nwsPeriodsToDays(periods);
    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({ date: "2026-12-18", dayLabel: "Fri", highTempC: null, conditionLabel: "Snow Showers" });
    expect(days[0].lowTempC).toBeCloseTo(-3.9, 1);
    expect(days[1]).toMatchObject({ date: "2026-12-19", dayLabel: "Sat", conditionLabel: "Chance Snow", precipitationProbability: 40 });
    expect(days[1].highTempC).toBeCloseTo(-1.1, 1);
    expect(days[1].lowTempC).toBeCloseTo(-7.8, 1);
  });

  it("builds the current reading from the hourly forecast", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/points/")) {
        return jsonResponse({
          properties: {
            forecast: "https://api.weather.gov/gridpoints/SEW/150,40/forecast",
            forecastHourly: "https://api.weather.gov/gridpoints/SEW/150,40/forecast/hourly",
          },
        });
      }
      if (url.endsWith("/hourly")) {
        return jsonResponse({ properties: { periods: [{ temperature: 28, temperatureUnit: "F", windSpeed: "7 mph" }] } });
      }
      return jsonResponse({ properties: { periods } });
    });
    const snapshot = await fetchNwsSnapshot({ lat: 46.8717, lng: -121.5167 });
    expect(snapshot.forecast).toHaveLength(2);
    expect(snapshot.climate.currentTempC).toBeCloseTo(-2.2, 1);
    expect(snapshot.climate.windSpeedKph).toBeCloseTo(11.3, 1);
  });

  it("refuses forecast links that point away from weather.gov", async () => {
    jest.spyOn(global, "fetch").mockImplementation(async () =>
      jsonResponse({ properties: { forecast: "https://example.com/forecast" } }),
    );
    await expect(fetchNwsSnapshot({ lat: 46.87, lng: -121.52 })).rejects.toThrow("Unexpected NWS address.");
  });

  it("stands in for Open-Meteo in the US when Open-Meteo is limited", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(global, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("open-meteo.com")) return jsonResponse({ reason: "Too many requests" }, 429);
      if (url.includes("/points/")) {
        return jsonResponse({
          properties: {
            forecast: "https://api.weather.gov/gridpoints/SEW/150,40/forecast",
            forecastHourly: "https://api.weather.gov/gridpoints/SEW/150,40/forecast/hourly",
          },
        });
      }
      if (url.endsWith("/hourly")) {
        return jsonResponse({ properties: { periods: [{ temperature: 28, temperatureUnit: "F", windSpeed: "7 mph" }] } });
      }
      return jsonResponse({ properties: { periods } });
    });
    const snapshot = await fetchClimateSnapshot({ lat: 46.8717, lng: -121.5167 });
    expect(snapshot.provider).toBe("National Weather Service");
    expect(snapshot.forecast.length).toBeGreaterThan(0);
  });

  it("reports no provider when nobody answers", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    jest.spyOn(global, "fetch").mockImplementation(async () => jsonResponse({}, 503));
    const snapshot = await fetchClimateSnapshot({ lat: 51.5, lng: -0.1 });
    expect(snapshot.provider).toBeNull();
    expect(snapshot.forecast).toEqual([]);
    expect(snapshot.climate.currentTempC).toBeNull();
  });
});
