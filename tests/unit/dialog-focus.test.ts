import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { tabTarget } from "@/lib/dialog-focus";

const SRC = path.join(process.cwd(), "src");
const read = (file: string) => readFileSync(path.join(SRC, file), "utf8");

describe("Tab inside a pop-up", () => {
  const tab = (current: number, outside = false) => tabTarget(3, current, false, outside);
  const shiftTab = (current: number, outside = false) => tabTarget(3, current, true, outside);

  it("goes round from the last control to the first, and back", () => {
    expect(tab(2)).toBe(0);
    expect(shiftTab(0)).toBe(2);
  });

  it("leaves the steps in between to the browser", () => {
    expect(tab(0)).toBeNull();
    expect(tab(1)).toBeNull();
    expect(shiftTab(2)).toBeNull();
  });

  it("starts from the frame, which has focus when the pop-up opens", () => {
    expect(tab(-1)).toBeNull();
    expect(shiftTab(-1)).toBe(2);
  });

  it("brings focus back when it slipped out to the page", () => {
    expect(tab(-1, true)).toBe(0);
    expect(shiftTab(-1, true)).toBe(2);
  });

  it("has nowhere to go when there's nothing to press", () => {
    expect(tabTarget(0, -1, false, true)).toBeNull();
  });
});

describe("pop-ups and chats", () => {
  const components = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx"));

  it("gives every pop-up that covers the page the same focus handling", () => {
    const modal = components.filter((file) => read(file).includes('aria-modal="true"'));
    expect(modal.length).toBeGreaterThanOrEqual(9);
    expect(modal.filter((file) => !/ref=\{\w+\}\s+tabIndex=\{-1\}/.test(read(file)) || !read(file).includes("useDialogFocus"))).toEqual([]);
  });

  it("leaves the demo runner alone, so the map works during a demo", () => {
    const demo = read("components/Demo/DemoRunner.tsx");
    expect(demo).not.toContain("useDialogFocus");
    expect(demo).not.toContain("aria-modal");
  });

  it("takes the closed chat out of the Tab order", () => {
    expect(read("components/agent-panel/AgentPanel.tsx")).toContain("inert={!panelOpen}");
  });

  it.each(["components/agent-panel/AgentChat.tsx", "components/Analysis/ChatPanel.tsx"])(
    "%s reads out answers once they're whole",
    (file) => {
      expect(read(file)).toMatch(/role="log"[\s\S]{0,200}aria-busy=\{(isLoading|loading)\}/);
    },
  );
});
