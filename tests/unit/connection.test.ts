import { isConstrainedConnection } from "@/lib/connection";

describe("connection hints", () => {
  it("treats data saver and 2G as constrained", () => {
    expect(isConstrainedConnection({ saveData: true, effectiveType: "4g" })).toBe(true);
    expect(isConstrainedConnection({ effectiveType: "slow-2g" })).toBe(true);
    expect(isConstrainedConnection({ effectiveType: "2g" })).toBe(true);
  });

  it("leaves normal connections and unknown browsers alone", () => {
    expect(isConstrainedConnection({ effectiveType: "3g" })).toBe(false);
    expect(isConstrainedConnection({ effectiveType: "4g", saveData: false })).toBe(false);
    expect(isConstrainedConnection(null)).toBe(false);
    expect(isConstrainedConnection(undefined)).toBe(false);
  });
});
