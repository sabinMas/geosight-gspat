import type { ReactElement, ReactNode } from "react";
import { runHook } from "./hook-harness";
import { MobileBottomSheet } from "@/components/Mobile/MobileBottomSheet";

jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());

describe("pressing the sheet's row", () => {
  beforeAll(() => {
    Object.assign(globalThis, { window: { innerHeight: 844, setTimeout: () => 0 } });
  });
  afterAll(() => void Reflect.deleteProperty(globalThis, "window"));

  const press = async (slidPx: number, heldMs: number, target: object) => {
    const onSnapChange = jest.fn();
    const view = runHook(MobileBottomSheet, { snap: "peek" as const, onSnapChange, peekContent: null, children: null });
    await view.flush();
    const sheet = view.result as ReactElement<{ children: ReactNode[] }>;
    const row = sheet.props.children[0] as ReactElement<Record<string, (event: object) => void>>;
    const at = (clientY: number, timeStamp: number, type = "pointermove") => ({
      type, clientY, timeStamp, target, buttons: 1, button: 0, pointerType: "touch", pointerId: 1, currentTarget: {},
    });
    row.props.onPointerDown(at(700, 1_000, "pointerdown"));
    row.props.onPointerMove(at(700 + slidPx, 1_000 + heldMs / 2));
    row.props.onPointerUp(at(700 + slidPx, 1_000 + heldMs, "pointerup"));
    // Some browsers send a click after this and some don't; it must not count twice.
    row.props.onClick({});
    return onSnapChange.mock.calls;
  };
  const name = { closest: () => null };

  it("opens on a tap that slid a little", async () => {
    expect(await press(10, 120, name)).toEqual([["half"]]);
    expect(await press(0, 120, name)).toEqual([["half"]]);
  });

  it("still asks GeoSight when that tap was on its button", async () => {
    const click = jest.fn();
    expect(await press(-10, 120, { closest: () => ({ click }) })).toEqual([]);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
