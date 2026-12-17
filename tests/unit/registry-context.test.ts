import { resolveRegistryContextFromDemographics } from "@/lib/source-registry";

describe("resolveRegistryContextFromDemographics", () => {
  it("reads a US county lookup's CA as California, not Canada", () => {
    const ctx = resolveRegistryContextFromDemographics({ stateCode: "CA", geographicGranularity: "county" });
    expect(ctx.countryCode).toBe("US");
    expect(ctx.stateCode).toBe("CA");
    expect(ctx.scopes).toContain("us");
    expect(ctx.scopes).not.toContain("canada");
  });

  it("reads a country lookup's CA as Canada, not California", () => {
    const ctx = resolveRegistryContextFromDemographics({ stateCode: "CA", geographicGranularity: "country" });
    expect(ctx.countryCode).toBe("CA");
    expect(ctx.scopes).toContain("canada");
    expect(ctx.scopes).not.toContain("us");
  });

  it("keeps Washington scope for WA county lookups", () => {
    const ctx = resolveRegistryContextFromDemographics({ stateCode: "WA", geographicGranularity: "county" });
    expect(ctx.scopes).toEqual(expect.arrayContaining(["us", "us-wa"]));
  });

  it("does not read India or Germany as US states", () => {
    expect(resolveRegistryContextFromDemographics({ stateCode: "IN", geographicGranularity: "country" }).scopes).not.toContain("us");
    expect(resolveRegistryContextFromDemographics({ stateCode: "DE", geographicGranularity: "country" }).scopes).toContain("europe");
  });

  it("maps a NUTS 2 code to its country", () => {
    const ctx = resolveRegistryContextFromDemographics({ stateCode: "DE21", geographicGranularity: "nuts2_region" });
    expect(ctx.countryCode).toBe("DE");
    expect(ctx.scopes).toContain("europe");
  });

  it("falls back to global with no code", () => {
    expect(resolveRegistryContextFromDemographics(null).scopes).toEqual(["global"]);
  });
});
