import { getFloodZone, nearestBaseFloodElevationFt } from "@/lib/fema-flood";
import { describeFlood, femaFloodCheck, floodLevel } from "@/lib/flood-risk";
import { buildResilienceScore } from "@/lib/resilience-score";
import { scoreFloodRisk } from "@/lib/scoring";
import type { FloodZoneResult, GeodataResult } from "@/types";

const HOUSTON = [29.76, -95.37] as const;
const LYON = [45.76, 4.84] as const;
const realFetch = global.fetch;
let warn: jest.SpyInstance;

/** Answers the flood zone, BFE and river forecast calls. */
function serve({ zones, bfe = { features: [] } }: { zones: unknown; bfe?: unknown }) {
  const urls: URL[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.hostname.includes("open-meteo")) {
      return new Response(JSON.stringify({ daily: { river_discharge: [3, 4, 5] } }));
    }
    return new Response(JSON.stringify(url.pathname.includes("/28/") ? zones : bfe));
  }) as typeof fetch;
  return urls;
}

const zone = (FLD_ZONE: string, ZONE_SUBTY: string | null = null, SFHA_TF = "F") => ({
  attributes: { FLD_ZONE, ZONE_SUBTY, SFHA_TF },
});

beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
  global.fetch = realFetch;
});

describe("the FEMA lookup", () => {
  it("asks only for fields in FEMA's published layer", async () => {
    const urls = serve({ zones: { features: [zone("X", "AREA OF MINIMAL FLOOD HAZARD")] } });
    const { result, fema } = await getFloodZone(...HOUSTON);
    expect(fema).toBe("mapped");
    expect(result?.floodZone).toBe("X");
    const fields = urls.filter((url) => url.pathname.includes("/28/")).map((url) => url.searchParams.get("outFields"));
    expect(new Set(fields)).toEqual(new Set(["FLD_ZONE,ZONE_SUBTY,SFHA_TF"]));
  });

  it("reads an ArcGIS error inside HTTP 200 as a failure, not as no zone", async () => {
    serve({ zones: { error: { code: 400, message: "Failed to execute query." } } });
    const lookup = await getFloodZone(...HOUSTON);
    expect(lookup.fema).toBe("failed");
    expect(lookup.result?.source).toBe("glofas");
  });

  it("tells an unmapped spot from a failure", async () => {
    serve({ zones: { features: [] } });
    expect((await getFloodZone(...HOUSTON)).fema).toBe("unmapped");
    serve({ zones: { features: [zone("AREA NOT INCLUDED")] } });
    expect((await getFloodZone(...HOUSTON)).fema).toBe("unmapped");
  });

  it("does not expect a FEMA map outside the US", async () => {
    serve({ zones: { features: [] } });
    expect((await getFloodZone(...LYON)).fema).toBe("outside");
  });

  it("goes by the riskier zone on a shared edge", async () => {
    serve({ zones: { features: [zone("X", "AREA OF MINIMAL FLOOD HAZARD"), zone("AE", "FLOODWAY", "T")] } });
    expect((await getFloodZone(...HOUSTON)).result).toMatchObject({ floodZone: "AE", isSpecialFloodHazard: true });
  });
});

describe("nearestBaseFloodElevationFt", () => {
  const line = (ELEV: unknown, lngOffset: number, LEN_UNIT = "Feet") => ({
    attributes: { ELEV: ELEV as number, LEN_UNIT },
    geometry: { paths: [[[-95.37 + lngOffset, 29.75], [-95.37 + lngOffset, 29.77]]] },
  });

  it("takes the closest line, not the first", () => {
    expect(nearestBaseFloodElevationFt([line(60, 0.004), line(52, 0.001)], ...HOUSTON)).toBe(52);
  });

  it("is empty without an elevation, a shape, or for FEMA's not-known value", () => {
    expect(nearestBaseFloodElevationFt([line(-9999, 0.001), line(null, 0.001)], ...HOUSTON)).toBeNull();
    expect(nearestBaseFloodElevationFt([{ attributes: { ELEV: 50 } }], ...HOUSTON)).toBeNull();
  });

  it("turns meters into feet", () => {
    expect(nearestBaseFloodElevationFt([line(10, 0.001, "Meters")], ...HOUSTON)).toBeCloseTo(32.8, 1);
  });
});

const fema = (floodZone: string, label: string, isSpecialFloodHazard = false): FloodZoneResult => ({
  floodZone,
  label,
  isSpecialFloodHazard,
  source: "fema",
});
const river: FloodZoneResult = {
  floodZone: "GloFAS",
  label: "Low river discharge",
  isSpecialFloodHazard: false,
  source: "glofas",
  dischargeRiskLabel: "Low",
};
const spot = (floodZone: FloodZoneResult | null, rest: Record<string, unknown> = {}) =>
  ({
    floodZone,
    hazards: { activeFireCount7d: null, nearestFireKm: null },
    hazardAlerts: null,
    sources: { floodZone: { status: "limited" }, epaHazards: { status: "limited" } },
    ...rest,
  }) as unknown as GeodataResult;

describe("how risky a zone is", () => {
  it.each([
    [fema("AE", "Zone AE", true), "high", 0],
    [fema("X", "Zone X - area of minimal flood hazard"), "low", 100],
    [fema("X", "Zone X - 0.2 pct annual chance flood hazard"), "moderate", 65],
    [fema("X", "Zone X - area with reduced flood risk due to levee"), "moderate", 65],
    [fema("D", "Zone D"), "undetermined", 65],
  ])("%j is %s", (flood, level, score) => {
    expect(floodLevel(flood)).toBe(level);
    expect(scoreFloodRisk(spot(flood))).toBe(score);
    const domain = buildResilienceScore(spot(flood))?.domains.find((entry) => entry.key === "flood");
    expect(domain?.status === "good").toBe(level === "low");
  });
});

describe("a river forecast", () => {
  it("is never a flood level, and never hides that FEMA didn't answer", () => {
    expect(floodLevel(river)).toBeNull();
    expect(describeFlood(spot(river, { femaFloodCheck: "failed" }))).toMatch(
      /^Couldn't get FEMA's flood zone\. .*not a flood zone/,
    );
    expect(describeFlood(spot(river, { femaFloodCheck: "unmapped" }))).toMatch(/^FEMA has no flood map here/);
  });

  it("counts an old saved brief's gap as a failure", () => {
    expect(femaFloodCheck(spot(river))).toBe("failed");
    expect(femaFloodCheck(spot(null))).toBe("failed");
  });

  it("doesn't blame FEMA in an old saved brief from abroad", () => {
    const abroad = { sources: { floodZone: { status: "limited" }, weatherAlerts: { status: "unavailable" } } };
    expect(femaFloodCheck(spot(null, abroad))).toBe("outside");
    expect(describeFlood(spot(null, abroad))).toBe("FEMA flood maps only cover the US");
  });
});
