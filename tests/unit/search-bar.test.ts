import type { ReactElement, ReactNode } from "react";
import { runHook } from "./hook-harness";
import { SearchBar } from "@/components/Shell/SearchBar";
import { resolveLocationFromQuery } from "@/lib/location-search";
import { PlaceNotFoundError } from "@/lib/place-lookup";
import type { LocationSearchResult } from "@/types";

jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());
jest.mock("@/lib/location-search");

type Props = Record<string, unknown> & { children?: ReactNode };

/** The first element in what a component returned that fits. */
function find(node: ReactNode, fits: (element: ReactElement<Props>) => boolean): ReactElement<Props> | null {
  for (const child of Array.isArray(node) ? node : [node]) {
    if (!child || typeof child !== "object" || !("props" in child)) continue;
    const element = child as ReactElement<Props>;
    const hit = fits(element) ? element : find(element.props.children, fits);
    if (hit) return hit;
  }
  return null;
}

describe("a slow typed search", () => {
  // Node 20, which CI runs, has no navigator.
  const ownNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  beforeAll(() => {
    Object.assign(globalThis, { window: { setTimeout: () => 0, clearTimeout: () => undefined } });
    Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
  });
  afterAll(() => {
    Reflect.deleteProperty(globalThis, "window");
    if (ownNavigator) Object.defineProperty(globalThis, "navigator", ownNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });

  const typeAndGo = async (finish: "found" | "missing", tapMeanwhile: boolean) => {
    let answer = () => {};
    jest.mocked(resolveLocationFromQuery).mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          answer = () =>
            finish === "found"
              ? resolve({ name: "Kent, WA", coordinates: { lat: 47.38, lng: -122.23 } } as LocationSearchResult)
              : reject(new PlaceNotFoundError());
        }),
    );
    const onLocate = jest.fn();
    const props = { compact: true, onLocate, pickCount: 1, syncValue: "" };
    const view = runHook(SearchBar, props);
    await view.flush();
    (find(view.result, (el) => "onChange" in el.props)!.props.onChange as (event: unknown) => void)({ target: { value: "Kent" } });
    await view.flush();
    (find(view.result, (el) => el.type === "form")!.props.onSubmit as (event: unknown) => void)({ preventDefault() {} });
    await view.flush();
    if (tapMeanwhile) await view.show({ ...props, pickCount: 2, syncValue: "47.1, -121.2" });
    answer();
    await view.flush();
    return { onLocate, error: find(view.result, (el) => el.props.role === "alert")?.props.children };
  };

  it("doesn't replace a spot tapped while it ran, or complain about the old search", async () => {
    expect((await typeAndGo("found", true)).onLocate).not.toHaveBeenCalled();
    expect((await typeAndGo("missing", true)).error).toBeUndefined();
  });

  it("still opens the place, or says it wasn't found, when nothing else was picked", async () => {
    expect((await typeAndGo("found", false)).onLocate).toHaveBeenCalledTimes(1);
    expect((await typeAndGo("missing", false)).error).toContain("Couldn't find Kent");
  });
});
