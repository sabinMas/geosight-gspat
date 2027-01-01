import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteReadinessCard } from "@/components/Explore/SiteReadinessCard";
import { buildSoilQuery, getSoilProfile } from "@/lib/soil-profile";
import type { GeodataResult } from "@/types";
import { briefFixture } from "../playwright/phone-fixtures";

const HOUSTON = { lat: 29.76, lng: -95.37 };

describe("the Soil Data Access query", () => {
  const query = buildSoilQuery(HOUSTON);

  it("takes texture from the texture table, since chorizon has no texture column", () => {
    expect(query).not.toContain("texturerv");
    expect(query).not.toMatch(/\bch\.tex/);
    expect(query).toMatch(/LEFT JOIN chtexturegrp tg ON ch\.chkey = tg\.chkey AND tg\.rvindicator = 'Yes'/);
    expect(query).toContain("tg.texdesc");
  });

  it("puts longitude first in the point", () => {
    expect(query).toContain("POINT(-95.37 29.76)");
  });
});

describe("getSoilProfile in the US", () => {
  const realFetch = global.fetch;
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    global.fetch = realFetch;
  });

  it("asks for column names and reads them", async () => {
    let body = "";
    global.fetch = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body);
      return new Response(
        JSON.stringify({
          Table: [
            [
              "mapUnitName",
              "drainageClass",
              "hydrologicGroup",
              "depthToWaterTableCm",
              "depthToBedrockCm",
              "dominantTexture",
              "kFactor",
              "availableWaterStorageCm",
            ],
            ["Lake Charles clay", "Moderately well drained", "D", "0", null, "Clay", ".32", ""],
          ],
        }),
      );
    }) as typeof fetch;
    expect(await getSoilProfile(HOUSTON)).toEqual({
      mapUnitName: "Lake Charles clay",
      drainageClass: "Moderately well drained",
      hydrologicGroup: "D",
      depthToWaterTableCm: 0,
      depthToBedrockCm: null,
      dominantTexture: "Clay",
      kFactor: 0.32,
      availableWaterStorageCm: null,
    });
    expect(JSON.parse(body).format).toBe("JSON+COLUMNNAME");
  });

  it("stays empty when the service rejects the query", async () => {
    global.fetch = jest.fn(async () => new Response("Invalid query", { status: 400 })) as typeof fetch;
    expect((await getSoilProfile(HOUSTON)).drainageClass).toBeNull();
  });
});

describe("what the drainage class means", () => {
  const card = (drainageClass: string) =>
    renderToStaticMarkup(
      createElement(SiteReadinessCard, {
        geodata: {
          ...briefFixture(44, -86),
          soilProfile: { mapUnitName: "Grayling sand", drainageClass, hydrologicGroup: "A" },
        } as unknown as GeodataResult,
      }),
    );

  it.each(["Excessively drained", "Somewhat excessively drained"])("doesn't call %s ground poorly drained", (drainageClass) => {
    expect(card(drainageClass)).toContain("water drains fast");
    expect(card(drainageClass)).not.toMatch(/drains poorly|moderate drainage/);
  });

  it("still warns about ground that drains poorly", () => {
    expect(card("Very poorly drained")).toContain("drains poorly");
    expect(card("Moderately well drained")).toContain("moderate drainage");
  });
});
