import {
  NO_BRIEF_WATCH,
  phoneSpotLift,
  snapAfterDrag,
  snapAfterTap,
  watchBrief,
  type BriefWatch,
} from "@/lib/phone-sheet";

const HEIGHTS = { peek: 116, half: 405, full: 743 };

describe("moving the phone sheet", () => {
  it("stays put for a small wobble", () => {
    expect(snapAfterDrag("half", -20, HEIGHTS)).toBe("half");
    expect(snapAfterDrag("half", 48, HEIGHTS)).toBe("half");
  });

  it("goes one stop for a short pull and all the way for a long one", () => {
    expect(snapAfterDrag("peek", -120, HEIGHTS)).toBe("half");
    expect(snapAfterDrag("peek", -600, HEIGHTS)).toBe("full");
    expect(snapAfterDrag("full", 150, HEIGHTS)).toBe("half");
    expect(snapAfterDrag("full", 640, HEIGHTS)).toBe("peek");
  });

  it("can't go past the ends", () => {
    expect(snapAfterDrag("full", -300, HEIGHTS)).toBe("full");
    expect(snapAfterDrag("peek", 90, HEIGHTS)).toBe("peek");
  });

  it("opens, opens fully, then closes on taps", () => {
    expect(snapAfterTap("peek")).toBe("half");
    expect(snapAfterTap("half")).toBe("full");
    expect(snapAfterTap("full")).toBe("peek");
  });
});

describe("opening the sheet when a brief arrives", () => {
  const run = (watch: BriefWatch, steps: Array<Parameters<typeof watchBrief>[1]>) => {
    const opened: boolean[] = [];
    for (const step of steps) {
      const next = watchBrief(watch, step);
      watch = next.watch;
      opened.push(next.open);
    }
    return { watch, opened };
  };
  const oldBrief = { spot: "a" };
  const newBrief = { spot: "b" };

  it("never opens for the empty start screen", () => {
    const { opened } = run(NO_BRIEF_WATCH, [
      { spotKey: null, loading: false, brief: null, error: null },
      { spotKey: null, loading: false, brief: null, error: "anything" },
    ]);
    expect(opened).toEqual([false, false]);
  });

  it("opens once, when the new spot's own brief is there", () => {
    const { opened } = run({ spotKey: "a", before: null, settled: true }, [
      // The first render after the pick still holds the old spot's brief.
      { spotKey: "b", loading: false, brief: oldBrief, error: null },
      { spotKey: "b", loading: true, brief: null, error: null },
      { spotKey: "b", loading: false, brief: newBrief, error: null },
      // Trails and land status are folded in later, as new objects.
      { spotKey: "b", loading: false, brief: { ...newBrief }, error: null },
    ]);
    expect(opened).toEqual([false, false, true, false]);
  });

  it("opens to show why there is no brief", () => {
    const { opened } = run(NO_BRIEF_WATCH, [
      { spotKey: "b", loading: true, brief: null, error: null },
      { spotKey: "b", loading: true, brief: null, error: null },
      { spotKey: "b", loading: false, brief: null, error: "Couldn't load." },
    ]);
    expect(opened).toEqual([false, false, true]);
  });

  it("stays down after the person moved it for this spot", () => {
    const moved: BriefWatch = { spotKey: "b", before: null, settled: true };
    expect(run(moved, [{ spotKey: "b", loading: false, brief: newBrief, error: null }]).opened).toEqual([false]);
  });
});

describe("phoneSpotLift", () => {
  it("puts the spot between the search bar and the half-open sheet", () => {
    const height = 844;
    const y = height / 2 - phoneSpotLift(height);
    expect(y).toBeGreaterThan(60 + 40);
    expect(y).toBeLessThan(height * 0.52 - 40);
  });

  it("doesn't push the spot down on a very short screen", () => {
    expect(phoneSpotLift(100)).toBe(0);
  });
});
