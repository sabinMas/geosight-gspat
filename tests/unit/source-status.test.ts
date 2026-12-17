import { downgradeEmptyLiveSources, hasMeaningfulValue } from "@/lib/source-metadata";
import type { DataSourceMeta } from "@/types";

const meta = (status: DataSourceMeta["status"]): DataSourceMeta => ({
  id: "x",
  label: "X",
  provider: "P",
  status,
  freshness: "",
  coverage: "",
  confidence: "ok",
  lastUpdated: null,
});

describe("hasMeaningfulValue", () => {
  it("treats all-null objects and empty arrays as empty", () => {
    expect(hasMeaningfulValue({ a: null, b: { c: null } })).toBe(false);
    expect(hasMeaningfulValue([])).toBe(false);
    expect(hasMeaningfulValue(null)).toBe(false);
  });
  it("finds a real reading", () => {
    expect(hasMeaningfulValue({ a: null, b: { c: 0 } })).toBe(true);
    expect(hasMeaningfulValue("Zone X")).toBe(true);
  });
});

describe("downgradeEmptyLiveSources", () => {
  it("marks a live row with no values as limited and keeps real rows live", () => {
    const geodata = { sources: { soil: meta("live"), elev: meta("live"), gone: meta("unavailable") } };
    downgradeEmptyLiveSources(geodata, { soil: { texture: null }, elev: 14, gone: null });
    expect(geodata.sources.soil.status).toBe("limited");
    expect(geodata.sources.elev.status).toBe("live");
    expect(geodata.sources.gone.status).toBe("unavailable");
  });
});
