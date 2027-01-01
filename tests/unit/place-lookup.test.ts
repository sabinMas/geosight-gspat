import { resolveLocationQuery } from "@/lib/cesium-search";
import { fetchLocationSuggestions } from "@/lib/location-search";
import { ExternalRequestTimeoutError } from "@/lib/network";
import { describeLookupFailure, PlaceNotFoundError } from "@/lib/place-lookup";

const realFetch = global.fetch;

function answer(status: number, body: unknown) {
  global.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
}

afterEach(() => {
  global.fetch = realFetch;
});

describe("looking up a place", () => {
  it("tells 'nothing matched' apart from 'couldn't check'", async () => {
    answer(404, { error: "No matching place found." });
    await expect(fetchLocationSuggestions("Harts Pas")).rejects.toBeInstanceOf(PlaceNotFoundError);
    await expect(resolveLocationQuery("Harts Pas")).rejects.toBeInstanceOf(PlaceNotFoundError);

    answer(502, { error: "Geocoding is temporarily unavailable." });
    await expect(fetchLocationSuggestions("Harts Pas")).rejects.not.toBeInstanceOf(PlaceNotFoundError);
  });

  it("names the place and the next step", () => {
    expect(describeLookupFailure(" Harts Pas ", new PlaceNotFoundError())).toBe(
      "Couldn't find Harts Pas. Check the spelling, or type lat, long.",
    );
  });

  it("never says a place wasn't found when it couldn't be checked", () => {
    const cases = [
      describeLookupFailure("Harts Pass", new Error("Geocoding is temporarily unavailable.")),
      describeLookupFailure("Harts Pass", new ExternalRequestTimeoutError(8000)),
      describeLookupFailure("Harts Pass", new TypeError("Failed to fetch"), false),
    ];
    for (const message of cases) {
      expect(message).toContain("Harts Pass");
      expect(message).not.toMatch(/couldn't find|spelling/i);
      expect(message).not.toMatch(/geocod|failed to fetch|8000/i);
    }
    expect(cases[2]).toMatch(/^No signal/);
  });
});
