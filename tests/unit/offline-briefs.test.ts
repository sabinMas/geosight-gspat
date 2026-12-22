import {
  describeSavedAge,
  findSavedBrief,
  isBriefPinned,
  listSavedBriefs,
  pinBrief,
  readSavedBriefs,
  roundCoordinate,
  saveBrief,
  unpinBrief,
} from "@/lib/offline-briefs";
import type { GeodataResult } from "@/types";

class MemoryStorage {
  private store = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    if (value.length > this.quota) throw new Error("QuotaExceededError");
    this.store.set(key, value);
  }
}

const fake = (tag: string) => ({ elevationMeters: tag.length }) as unknown as GeodataResult;

describe("offline briefs", () => {
  it("rounds coordinates to four decimals", () => {
    expect(roundCoordinate(47.123456)).toBe(47.1235);
    expect(roundCoordinate(-121.98764)).toBe(-121.9876);
  });

  it("finds a saved brief near the point and ignores far ones", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    saveBrief(47.5, -121.5, fake("a"), storage, 1000);
    expect(findSavedBrief(47.505, -121.5, storage)?.savedAt).toBe(1000);
    expect(findSavedBrief(48, -121.5, storage)).toBeNull();
  });

  it("keeps the newest entries and replaces the same spot", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    for (let i = 0; i < 12; i += 1) saveBrief(40 + i, -100, fake("x"), storage, i);
    saveBrief(51, -100, fake("y"), storage, 99);
    const saved = readSavedBriefs(storage);
    expect(saved).toHaveLength(8);
    expect(saved[0].savedAt).toBe(99);
    expect(saved.filter((entry) => entry.lat === 51)).toHaveLength(1);
  });

  it("drops old entries when storage is full", () => {
    const memory = new MemoryStorage();
    const storage = memory as unknown as Storage;
    saveBrief(40, -100, fake("a"), storage, 1);
    memory.quota = 80;
    saveBrief(41, -100, fake("b"), storage, 2);
    const saved = readSavedBriefs(storage);
    expect(saved[0].lat).toBe(41);
    expect(saved).toHaveLength(1);
  });

  it("keeps a pinned brief when newer recent ones arrive", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    pinBrief(46, -121, "Chinook Pass", fake("p"), storage, 1);
    for (let i = 0; i < 12; i += 1) saveBrief(40 + i * 0.1, -100, fake("x"), storage, 10 + i);
    const saved = readSavedBriefs(storage);
    expect(saved).toHaveLength(9);
    expect(saved.filter((entry) => entry.pinned)).toHaveLength(1);
    expect(isBriefPinned(46, -121, storage)).toBe(true);
    expect(listSavedBriefs(storage)[0].name).toBe("Chinook Pass");
  });

  it("keeps the pin and name when the same spot is refreshed", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    pinBrief(46, -121, "Chinook Pass", fake("p"), storage, 1);
    saveBrief(46.0001, -121, fake("fresh"), storage, 50);
    const saved = readSavedBriefs(storage);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ pinned: true, name: "Chinook Pass", savedAt: 50 });
  });

  it("unpins a brief without deleting it", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    pinBrief(46, -121, "Chinook Pass", fake("p"), storage, 1);
    unpinBrief(46, -121, storage);
    expect(isBriefPinned(46, -121, storage)).toBe(false);
    expect(readSavedBriefs(storage)).toHaveLength(1);
  });

  it("lists pinned briefs first, newest first", () => {
    const storage = new MemoryStorage() as unknown as Storage;
    saveBrief(40, -100, fake("a"), storage, 5);
    pinBrief(41, -100, "Old pin", fake("b"), storage, 1);
    pinBrief(42, -100, "New pin", fake("c"), storage, 3);
    saveBrief(43, -100, fake("d"), storage, 9);
    expect(listSavedBriefs(storage).map((entry) => entry.lat)).toEqual([42, 41, 43, 40]);
  });

  it("drops recent briefs before pinned ones when storage is full", () => {
    const memory = new MemoryStorage();
    const storage = memory as unknown as Storage;
    pinBrief(41, -100, "Keep", fake("a"), storage, 1);
    saveBrief(42, -100, fake("b"), storage, 2);
    memory.quota = 130;
    saveBrief(43, -100, fake("c"), storage, 3);
    const saved = readSavedBriefs(storage);
    expect(saved.some((entry) => entry.pinned)).toBe(true);
    expect(saved.some((entry) => entry.lat === 42)).toBe(false);
  });

  it("describes the age of a saved brief", () => {
    expect(describeSavedAge(0, 30_000)).toBe("just now");
    expect(describeSavedAge(0, 25 * 60_000)).toBe("25 min ago");
    expect(describeSavedAge(0, 3 * 3_600_000)).toBe("3 hr ago");
  });
});
