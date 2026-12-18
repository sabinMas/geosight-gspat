import { spotFormats } from "@/lib/spot-formats";

describe("spotFormats", () => {
  it("gives decimal, UTM and MGRS for a Washington spot", () => {
    const formats = spotFormats({ lat: 47.6062, lng: -122.3321 });
    expect(formats.map((f) => f.label)).toEqual(["Lat, long", "UTM", "MGRS"]);
    expect(formats[0].value).toBe("47.60620, -122.33210");
    expect(formats[1].value).toMatch(/^10T \d{6}E \d{7}N$/);
    expect(formats[2].value).toMatch(/^10T [A-Z]{2} \d{5} \d{5}$/);
  });

  it("keeps only decimal degrees where UTM doesn't apply", () => {
    expect(spotFormats({ lat: 85, lng: 0 }).map((f) => f.label)).toEqual(["Lat, long"]);
  });
});
