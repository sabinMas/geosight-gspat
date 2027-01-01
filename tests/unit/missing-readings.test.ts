import { describeClimateReading, describeNearestFeature } from "@/lib/scoring";

describe("missing readings say so plainly", () => {
  it("says no mapped feature was found instead of 'unknown distance'", () => {
    expect(describeNearestFeature({ name: "Nearby mapped waterway", distanceKm: null }, "water")).toBe(
      "No mapped water found in the OpenStreetMap search area.",
    );
    expect(describeNearestFeature({ name: "Road network", distanceKm: null }, "road")).toMatch(/No mapped roads/);
    expect(describeNearestFeature({ name: "Snow Lake", distanceKm: 1.2 }, "water")).toMatch(/^Snow Lake at /);
  });

  it("lists only the weather readings that came back", () => {
    const empty = {
      currentTempC: null,
      averageTempC: null,
      dailyHighTempC: null,
      dailyLowTempC: null,
      coolingDegreeDays: null,
      precipitationMm: null,
      windSpeedKph: null,
      airQualityIndex: null,
      weatherRiskSummary: null,
    };
    expect(describeClimateReading(empty)).toBe("Weather not available for this spot right now.");
    expect(describeClimateReading({ ...empty, averageTempC: 2.5 })).toBe("Today: average 2.5 C.");
    expect(describeClimateReading({ ...empty, averageTempC: 2.5, precipitationMm: 0 })).toBe("Today: average 2.5 C, 0 mm of rain or snow.");
  });
});
