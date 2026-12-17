import { createDeadline, remainingMs } from "@/lib/deadline";

describe("remainingMs", () => {
  it("uses the provider timeout when the deadline is further away", () => {
    expect(remainingMs(10_000, 3_000, 0)).toBe(3_000);
  });

  it("uses what is left of the deadline when that is shorter", () => {
    expect(remainingMs(10_000, 8_000, 6_000)).toBe(4_000);
  });

  it("never goes below zero", () => {
    expect(remainingMs(10_000, 8_000, 12_000)).toBe(0);
  });
});

describe("createDeadline", () => {
  it("resolves when the promise settles in time", async () => {
    const { timed } = createDeadline(1_000);
    await expect(timed(Promise.resolve("ok"), 500, "fast")).resolves.toBe("ok");
  });

  it("rejects once the shared deadline passes, even with a longer timeout", async () => {
    const { timed } = createDeadline(20);
    const slow = new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));
    await expect(timed(slow, 5_000, "slow source")).rejects.toThrow("slow source timed out");
  });
});
