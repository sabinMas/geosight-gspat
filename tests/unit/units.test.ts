import { formatDistance, formatHeight, formatRain, formatTemp, formatWind, unitsFor } from "@/lib/units";

describe("units", () => {
  it("are US on US ground and metric elsewhere", () => {
    expect(unitsFor({ lat: 48.72, lng: -120.67 })).toBe("us"); // Harts Pass
    expect(unitsFor({ lat: 64.8, lng: -147.7 })).toBe("us"); // Fairbanks
    expect(unitsFor({ lat: 43.084, lng: -79.067 })).toBe("us"); // Niagara Falls, NY
    expect(unitsFor({ lat: 51.18, lng: -115.57 })).toBe("metric"); // Banff
    expect(unitsFor({ lat: 46.55, lng: 7.98 })).toBe("metric"); // Swiss Alps
    expect(unitsFor(null)).toBe("metric");
  });

  it("read the way people say them", () => {
    expect(formatTemp(4, "us")).toBe("39°F");
    expect(formatTemp(-12.9, "metric")).toBe("-13°C");
    expect(formatHeight(1897, "us")).toBe("6,224 ft");
    expect(formatHeight(1897, "metric")).toBe("1,897 m");
    expect(formatWind(11, "us")).toBe("7 mph");
    expect(formatWind(11, "metric")).toBe("11 km/h");
    expect(formatDistance(1.2, "us")).toBe("0.7 mi");
    expect(formatDistance(0.05, "us")).toBe("160 ft");
    expect(formatDistance(40, "us")).toBe("25 mi");
    expect(formatDistance(1.2, "metric")).toBe("1.2 km");
    expect(formatDistance(0.05, "metric")).toBe("50 m");
    expect(formatRain(0, "us")).toBe("0 in");
    expect(formatRain(0.1, "us")).toBe("a trace");
    expect(formatRain(12.7, "us")).toBe("0.50 in");
    expect(formatRain(12.7, "metric")).toBe("12.7 mm");
  });
});
