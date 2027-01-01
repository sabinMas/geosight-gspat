import { fetchFireHistory, parseHistoryFires, parseLiveFires } from "@/lib/fire-history";

const PARADISE = { lat: 39.76, lng: -121.62 };
const NOW = new Date("2026-12-31T06:00:00Z");

const history = (...rows: Array<[number, string, number]>) => ({
  features: rows.map(([FIRE_YEAR_INT, INCIDENT, acres]) => ({
    attributes: { FIRE_YEAR_INT, INCIDENT, acres },
  })),
});

// Real answers from the services on Dec 31, 2026, cut down.
const ALL_YEARS = history([2018, "CAMP", 153335.6], [2018, "STONEY", 954.6071], [2017, "CHEROKEE", 8415.8]);
const RECENT = history(
  [2020, "Claremont", 318776.9],
  [2021, "DIXIE", 963405.4],
  [2024, "PARK", 429602.8],
  [2024, "THOMPSON", 3782.467],
);
const LIVE = {
  features: [
    {
      attributes: {
        poly_IncidentName: "PALISADES",
        poly_GISAcres: 23448,
        attr_IncidentName: "Palisades",
        attr_IncidentSize: 23448,
        attr_FireDiscoveryDateTime: 1736274600000,
        attr_UniqueFireIdentifier: "2025-CALFD-000738",
      },
    },
  ],
};

function respond(overrides: Record<string, () => Response> = {}) {
  return jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("All_Years_View")) return overrides.allYears?.() ?? new Response(JSON.stringify(ALL_YEARS));
    if (url.includes("2020s_Read_Only")) return overrides.recent?.() ?? new Response(JSON.stringify(RECENT));
    return overrides.live?.() ?? new Response(JSON.stringify(LIVE));
  });
}

describe("parseHistoryFires", () => {
  it("keeps one entry for a fire mapped twice, and tidies the name", () => {
    expect(parseHistoryFires(history([2016, "SADDLE", 700], [2016, "Saddle", 739.56]))).toEqual([
      { name: "Saddle", year: 2016, acres: 740 },
    ]);
    expect(parseHistoryFires(history([2018, "CAMP", 153335.6]))[0].name).toBe("Camp");
  });

  it("throws on an ArcGIS error or a cut-off list, instead of reading no fires", () => {
    expect(() => parseHistoryFires({ error: { message: "Invalid query" } })).toThrow(/Invalid query/);
    expect(() => parseHistoryFires({ features: [], exceededTransferLimit: true })).toThrow(/Incomplete/);
    expect(() => parseHistoryFires({})).toThrow(/Incomplete/);
  });
});

describe("parseLiveFires", () => {
  it("trusts the reported size over a wrong outline, and drops small fires", () => {
    // A real row: a 94 acre fire whose outline says 363,066 acres.
    const row = (attributes: Record<string, unknown>) => ({ features: [{ attributes }] });
    expect(
      parseLiveFires(
        row({ attr_IncidentName: "SLOANS 2", attr_IncidentSize: 94, poly_GISAcres: 363066.1, attr_UniqueFireIdentifier: "2020-MTFHA-000084" }),
      ),
    ).toEqual([{ name: "Sloans 2", year: 2020, acres: 94 }]);
    expect(parseLiveFires(row({ attr_IncidentSize: 0.1, attr_UniqueFireIdentifier: "2026-CAPNF-001128" }))).toEqual([]);
  });
});

describe("fetchFireHistory", () => {
  const realFetch = global.fetch;
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    global.fetch = realFetch;
  });

  it("joins the three layers without a gap or an overlap", async () => {
    const fetchMock = respond();
    global.fetch = fetchMock as typeof fetch;
    const summary = await fetchFireHistory(PARADISE, 10, NOW);

    expect(summary.status).toBe("ok");
    expect(summary.byYear.map((entry) => entry.year)).toEqual([
      2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026,
    ]);
    expect(summary.largestFires[0]).toEqual({ name: "Dixie", year: 2021, acres: 963405 });
    expect(summary.byYear.find((entry) => entry.year === 2018)).toEqual({ year: 2018, fireCount: 2, acres: 154291 });
    expect(summary.byYear.find((entry) => entry.year === 2022)).toEqual({ year: 2022, fireCount: 0, acres: 0 });
    expect(summary.hotYears).toEqual([2020, 2021, 2024]);

    const wheres = fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("where") ?? "");
    expect(wheres[0]).toContain("BETWEEN 2017 AND 2019");
    expect(wheres[1]).toContain("BETWEEN 2020 AND 2024");
    expect(wheres[2]).toContain("'2025-01-01 00:00:00'");
  });

  it("names the years that failed and leaves them blank, not zero", async () => {
    global.fetch = respond({
      recent: () => new Response(JSON.stringify({ error: { code: 400, message: "Unable to perform query" } })),
    }) as typeof fetch;
    const summary = await fetchFireHistory(PARADISE, 10, NOW);
    expect(summary.status).toBe("partial");
    expect(summary.unavailableYears).toEqual([2020, 2021, 2022, 2023, 2024]);
    expect(summary.byYear.find((entry) => entry.year === 2021)).toEqual({ year: 2021, fireCount: null, acres: null });
  });

  it("is unavailable when nothing loads", async () => {
    global.fetch = jest.fn(async () => new Response("busy", { status: 503 })) as typeof fetch;
    expect((await fetchFireHistory(PARADISE, 10, NOW)).status).toBe("unavailable");
  });

  it("says it has no maps outside the US instead of no fires", async () => {
    const fetchMock = respond();
    global.fetch = fetchMock as typeof fetch;
    const summary = await fetchFireHistory({ lat: 49.38, lng: -121.44 }, 10, NOW);
    expect(summary.status).toBe("not_covered");
    expect(fetchMock).toHaveBeenCalledTimes(0);
  });

  it("only asks the live layer when the search is short", async () => {
    const fetchMock = respond();
    global.fetch = fetchMock as typeof fetch;
    await fetchFireHistory(PARADISE, 2, NOW);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
