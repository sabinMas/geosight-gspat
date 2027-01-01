import type * as React from "react";

/**
 * Runs a hook without a browser: just enough of React's state, refs and
 * effects for hooks that fetch. Use it with
 * jest.mock("react", () => jest.requireActual("./hook-harness").mockReact()).
 */

type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: void | (() => void); set?: unknown };

let slots: Slot[] = [];
let cursor = 0;
let dirty = false;
let pending: Array<() => void> = [];

function slot(create: () => Slot): Slot {
  slots[cursor] ??= create();
  return slots[cursor++];
}

const changed = (before: readonly unknown[] | undefined, after: readonly unknown[] | undefined) =>
  !before || !after || after.some((value, index) => !Object.is(value, before[index]));

export function mockReact() {
  const useMemo = (make: () => unknown, deps?: readonly unknown[]) => {
    const own = slot(() => ({}));
    if (changed(own.deps, deps)) Object.assign(own, { value: make(), deps });
    return own.value;
  };
  return {
    ...jest.requireActual<typeof React>("react"),
    useState: (initial: unknown) => {
      const own = slot(() => {
        const made: Slot = { value: typeof initial === "function" ? initial() : initial };
        made.set = (next: unknown) => {
          const value = typeof next === "function" ? next(made.value) : next;
          if (!Object.is(value, made.value)) {
            made.value = value;
            dirty = true;
          }
        };
        return made;
      });
      return [own.value, own.set];
    },
    useId: () => "id",
    useRef: (initial: unknown) => slot(() => ({ value: { current: initial } })).value,
    useMemo,
    useCallback: (fn: unknown, deps?: readonly unknown[]) => useMemo(() => fn, deps),
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
      const own = slot(() => ({}));
      if (!changed(own.deps, deps)) return;
      own.deps = deps;
      pending.push(() => {
        own.cleanup?.();
        own.cleanup = effect();
      });
    },
  };
}

/** Starts a hook. `flush` renders until nothing changes; `result` is the last answer. */
export function runHook<Props, Result>(hook: (props: Props) => Result, first: Props) {
  slots = [];
  let props = first;
  const view = {
    result: undefined as unknown as Result,
    async flush() {
      for (let quiet = 0; quiet < 3; ) {
        dirty = false;
        cursor = 0;
        view.result = hook(props);
        const effects = pending;
        pending = [];
        effects.forEach((run) => run());
        // Let answered requests through.
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        quiet = dirty ? 0 : quiet + 1;
      }
    },
    async show(next: Props) {
      props = next;
      await view.flush();
    },
  };
  return view;
}
