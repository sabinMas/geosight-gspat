/**
 * The fire history card sends no `years`, so the route's own default decides
 * how far back people see.
 */
import { NextRequest } from "next/server";
import { GET } from "@/app/api/fire-history/route";

describe("/api/fire-history years", () => {
  const realFetch = global.fetch;

  beforeAll(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    global.fetch = jest.fn(
      async () =>
        new Response(JSON.stringify({ features: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    ) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  async function yearsSearched(query: string) {
    const response = await GET(
      new NextRequest(`http://localhost/api/fire-history?lat=39.7596&lng=-121.6219${query}`),
    );
    expect(response.status).toBe(200);
    return ((await response.json()) as { yearsSearched: number }).yearsSearched;
  }

  it("searches 10 years when the card sends no years", async () => {
    expect(await yearsSearched("")).toBe(10);
    expect(await yearsSearched("&years=")).toBe(10);
  });

  it("uses the years it is given, within limits", async () => {
    expect(await yearsSearched("&years=3")).toBe(3);
    expect(await yearsSearched("&years=99")).toBe(25);
  });
});
