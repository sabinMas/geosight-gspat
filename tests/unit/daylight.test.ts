import { describeDaylight, formatSpotClock } from "@/lib/daylight";
import type { WeatherForecastDay } from "@/types";

const day = (sunrise: string | null, sunset: string | null): WeatherForecastDay => ({
  date: "2026-12-18",
  dayLabel: "Fri",
  conditionLabel: null,
  weatherCode: null,
  highTempC: null,
  lowTempC: null,
  precipitationMm: null,
  precipitationProbability: null,
  windSpeedKph: null,
  uvIndex: null,
  sunrise,
  sunset,
});

describe("daylight", () => {
  it("formats the spot's local clock without shifting it", () => {
    expect(formatSpotClock("2026-12-18T07:52")).toBe("7:52 AM");
    expect(formatSpotClock("2026-12-18T16:20")).toBe("4:20 PM");
    expect(formatSpotClock("2026-12-18T00:05")).toBe("12:05 AM");
    expect(formatSpotClock("2026-12-18T12:00")).toBe("12:00 PM");
    expect(formatSpotClock("bad")).toBeNull();
  });

  it("describes sunrise, sunset and length of day", () => {
    expect(describeDaylight(day("2026-12-18T07:52", "2026-12-18T16:20"))).toBe(
      "Sunrise 7:52 AM, sunset 4:20 PM, about 8 h 28 min of light.",
    );
  });

  it("returns null when older briefs have no times", () => {
    expect(describeDaylight(day(null, null))).toBeNull();
    expect(describeDaylight(undefined)).toBeNull();
  });
});
