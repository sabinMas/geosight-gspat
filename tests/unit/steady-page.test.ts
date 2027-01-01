import { runHook } from "./hook-harness";
import { useWorkspacePresentation } from "@/hooks/useWorkspacePresentation";
import type { WorkspaceCardId } from "@/types";

jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());

beforeAll(() => {
  const kept = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    },
  };
});

afterAll(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("the explore page at rest", () => {
  it("stops rendering when nothing changes, even if the card list is a fresh copy each time", async () => {
    let renders = 0;
    const view = runHook((cards: WorkspaceCardId[]) => {
      renders += 1;
      if (renders > 50) throw new Error("The page never settles.");
      return useWorkspacePresentation("hiking", [...cards], [...cards], []);
    }, ["outdoor-fit", "hazard-context"]);
    await view.flush();
    expect(view.result.openCardIds).toEqual(["outdoor-fit"]);
    expect(renders).toBeLessThan(10);

    // A card that goes out of view still closes.
    await view.show(["hazard-context"]);
    expect(view.result.openCardIds).toEqual([]);
  });
});
