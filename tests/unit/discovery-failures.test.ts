import { DiscoveryError, runDiscoveryQuery } from "@/lib/discovery";

const anchor = {
  lat: "46.6021",
  lon: "-120.5059",
  display_name: "Yakima, Washington, United States",
  name: "Yakima",
  address: { city: "Yakima", state: "Washington", country: "United States", country_code: "us" },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("runDiscoveryQuery when live lookups fail", () => {
  const realFetch = global.fetch;

  afterEach(() => {
    global.fetch = realFetch;
  });

  it("gives a friendly, retryable error when place search times out", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("External request timed out after 12000ms");
    }) as typeof fetch;

    await expect(
      runDiscoveryQuery("quiet areas near Yakima", undefined, "http://localhost:3000"),
    ).rejects.toThrow(DiscoveryError);
    await expect(
      runDiscoveryQuery("quiet areas near Yakima", undefined, "http://localhost:3000"),
    ).rejects.not.toThrow(/12000ms/);
  });

  it("does not let a reverse-geocode timeout reject the whole shortlist", async () => {
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/search")) return jsonResponse([anchor]);
      if (url.includes("/reverse")) throw new Error("External request timed out after 12000ms");
      // Every candidate's geodata is unavailable too.
      return jsonResponse({ error: "down" }, 503);
    }) as typeof fetch;

    const attempt = runDiscoveryQuery(
      "quiet areas near Yakima",
      undefined,
      "http://localhost:3000",
    );
    // With no candidate data at all we expect the user-facing "no shortlist"
    // message, not the raw timeout from the reverse geocoder.
    await expect(attempt).rejects.toBeInstanceOf(DiscoveryError);
  });
});
