import { isInOrNearUs, isInUsTerritory } from "@/lib/us-territory";

const insideUs: Array<[string, number, number]> = [
  ["Seattle", 47.61, -122.33],
  ["Port Angeles", 48.12, -123.43],
  ["Chinook Pass", 46.87, -121.52],
  ["San Diego", 32.72, -117.16],
  ["Phoenix", 33.45, -112.07],
  ["Tucson", 32.22, -110.97],
  ["Denver", 39.74, -104.99],
  ["Big Bend", 29.25, -103.25],
  ["Houston", 29.76, -95.37],
  ["Miami", 25.76, -80.19],
  ["Naples FL", 26.14, -81.79],
  ["Tampa", 27.95, -82.46],
  ["Pensacola", 30.42, -87.22],
  ["New Orleans", 29.95, -90.07],
  ["Corpus Christi", 27.8, -97.4],
  ["Del Rio TX", 29.36, -100.9],
  ["Key West", 24.55, -81.78],
  ["New York", 40.71, -74.0],
  ["Rochester NY", 43.16, -77.61],
  ["Burlington VT", 44.48, -73.21],
  ["Bangor ME", 44.8, -68.77],
  ["Duluth", 46.79, -92.1],
  ["Minneapolis", 44.98, -93.27],
  ["Anchorage", 61.22, -149.9],
  ["Fairbanks", 64.84, -147.72],
  ["Utqiagvik", 71.29, -156.79],
  ["Juneau", 58.3, -134.42],
  ["Ketchikan", 55.34, -131.65],
  ["Adak", 51.88, -176.66],
  ["Attu", 52.9, 173.2],
  ["Honolulu", 21.31, -157.86],
  ["Hilo", 19.72, -155.08],
  ["San Juan PR", 18.47, -66.1],
  ["St Thomas", 18.34, -64.93],
];

const outsideUs: Array<[string, number, number]> = [
  ["Vancouver BC", 49.28, -123.12],
  ["Victoria BC", 48.43, -123.37],
  ["Calgary", 51.05, -114.07],
  ["Banff", 51.18, -115.57],
  ["Winnipeg", 49.9, -97.14],
  ["Thunder Bay", 48.38, -89.25],
  ["Toronto", 43.65, -79.38],
  ["Ottawa", 45.42, -75.7],
  ["Kingston ON", 44.23, -76.48],
  ["Montreal", 45.5, -73.57],
  ["Quebec City", 46.81, -71.21],
  ["Fredericton", 45.96, -66.64],
  ["Halifax", 44.65, -63.57],
  ["Yarmouth NS", 43.84, -66.12],
  ["Whitehorse", 60.72, -135.06],
  ["Yellowknife", 62.45, -114.37],
  ["Prince Rupert", 54.31, -130.32],
  ["Iqaluit", 63.75, -68.52],
  ["Hermosillo", 29.07, -110.96],
  ["Chihuahua", 28.63, -106.07],
  ["Monterrey", 25.69, -100.32],
  ["Ensenada", 31.87, -116.6],
  ["Mexico City", 19.43, -99.13],
  ["Havana", 23.11, -82.37],
  ["Nassau", 25.06, -77.35],
  ["Freeport Bahamas", 26.53, -78.7],
  ["Port-au-Prince", 18.59, -72.31],
  ["Santo Domingo", 18.49, -69.93],
  ["Tortola BVI", 18.43, -64.62],
  ["Bogota", 4.71, -74.07],
  ["Buenos Aires", -34.6, -58.38],
  ["Reykjavik", 64.15, -21.94],
  ["Tokyo", 35.68, 139.69],
];

describe("isInUsTerritory", () => {
  it.each(insideUs)("%s is in the US", (_name, lat, lng) => {
    expect(isInUsTerritory(lat, lng)).toBe(true);
  });

  it.each(outsideUs)("%s is not in the US", (_name, lat, lng) => {
    expect(isInUsTerritory(lat, lng)).toBe(false);
  });

  it("rejects non-finite input", () => {
    expect(isInUsTerritory(Number.NaN, -100)).toBe(false);
  });
});

describe("isInOrNearUs", () => {
  it.each([
    ["Niagara Falls NY", 43.09, -79.04],
    ["Calais ME", 45.18, -67.28],
    ["Eagle Pass TX", 28.71, -100.5],
    ["Lajitas TX", 29.26, -103.77],
    ["Boundary Waters MN", 48.35, -92.1],
    ["Point Roberts WA", 48.99, -123.06],
    ["Seattle", 47.61, -122.33],
  ])("keeps %s, which the simplified outline can miss", (_name, lat, lng) => {
    expect(isInOrNearUs(lat, lng)).toBe(true);
  });

  it.each([
    ["Banff", 51.18, -115.57],
    ["Vancouver", 49.28, -123.1],
    ["Toronto", 43.65, -79.38],
    ["Monterrey", 25.67, -100.31],
    ["Chihuahua", 28.63, -106.08],
    ["Havana", 23.11, -82.37],
    ["Paris", 48.85, 2.35],
  ])("leaves out %s", (_name, lat, lng) => {
    expect(isInOrNearUs(lat, lng)).toBe(false);
  });
});
