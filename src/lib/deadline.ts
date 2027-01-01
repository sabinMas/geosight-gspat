/**
 * A request-scoped time budget. Every call made through `timed` gives up at
 * whichever comes first: its own timeout or the shared deadline. That keeps a
 * route answering on time even when several slow sources run one after another.
 */
export type TimedRunner = <T>(promise: Promise<T>, timeoutMs: number, label: string) => Promise<T>;

export function remainingMs(deadline: number, timeoutMs: number, now: number = Date.now()) {
  return Math.max(0, Math.min(timeoutMs, deadline - now));
}

export function createDeadline(budgetMs: number, now: () => number = Date.now): {
  deadline: number;
  timed: TimedRunner;
} {
  const deadline = now() + budgetMs;

  const timed: TimedRunner = <T>(promise: Promise<T>, timeoutMs: number, label: string) => {
    const waitMs = remainingMs(deadline, timeoutMs, now());
    let handle: ReturnType<typeof setTimeout> | null = null;

    return Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        handle = setTimeout(() => {
          reject(new Error(`${label} timed out after ${waitMs}ms`));
        }, waitMs);
      }),
    ]).finally(() => {
      if (handle) {
        clearTimeout(handle);
      }
    });
  };

  return { deadline, timed };
}

/**
 * How each lookup stands once they've all finished or `cutoff` settles, whichever
 * is first. The ones still running are listed in `late` and count as not answered.
 */
export async function settleUntil<T extends Record<string, unknown>>(
  lookups: { [K in keyof T]: Promise<T[K]> },
  cutoff?: Promise<unknown>,
): Promise<{ results: { [K in keyof T]: PromiseSettledResult<T[K]> }; late: string[] }> {
  const results: Partial<Record<keyof T, PromiseSettledResult<unknown>>> = {};
  const names = Object.keys(lookups) as Array<keyof T & string>;
  const all = Promise.all(
    names.map(async (name) => {
      [results[name]] = await Promise.allSettled([lookups[name]]);
    }),
  );
  await (cutoff ? Promise.race([all, cutoff]) : all);

  const late = names.filter((name) => !results[name]);
  return {
    results: {
      ...Object.fromEntries(
        late.map((name) => [name, { status: "rejected", reason: new Error(`${name} was still loading`) }]),
      ),
      ...results,
    } as { [K in keyof T]: PromiseSettledResult<T[K]> },
    late,
  };
}
