import type { ReactElement, ReactNode } from "react";
import { runHook } from "./hook-harness";
import AgentChat from "@/components/agent-panel/AgentChat";

const mockPanel = {
  activeAgentId: "geo-analyst",
  geoContext: { lat: 47, lng: -121 },
  uiContext: null,
  queuedDrafts: {},
  queuedAutoSubmit: {},
  clearQueuedDraft: () => undefined,
  clearQueuedAutoSubmit: () => undefined,
};
jest.mock("react", () => jest.requireActual("./hook-harness").mockReact());
jest.mock("@/context/AgentPanelContext", () => ({ useAgentPanel: () => ({ ...mockPanel }) }));
jest.mock("@/components/ui/markdown-content", () => ({ MarkdownContent: () => null }));

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;

/** Every element on the chat's screen, top to bottom. */
function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

describe("the phone's chat", () => {
  const realFetch = global.fetch;
  /** Each question asked, with the way to answer it. */
  let asked: Array<{ body: { messages: Array<{ content: string }> }; answer: (text: string) => void }> = [];

  beforeEach(() => {
    asked = [];
    Object.assign(globalThis, { window: { setInterval: () => 0, clearInterval: () => undefined } });
    global.fetch = jest.fn(
      (_url: unknown, init: RequestInit) =>
        new Promise<Response>((resolve) => {
          asked.push({ body: JSON.parse(String(init.body)), answer: (text) => resolve(new Response(text)) });
        }),
    ) as unknown as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    Reflect.deleteProperty(globalThis, "window");
  });

  const open = () => runHook(() => AgentChat() as ReactNode, undefined);
  type View = ReturnType<typeof open>;
  const find = (view: View, prop: string) => elements(view.result).find((element) => prop in element.props)!;
  const ask = async (view: View, question: string) => {
    (find(view, "onChange").props.onChange as (event: object) => void)({ target: { value: question } });
    await view.flush();
    void (find(view, "onSubmit").props.onSubmit as (event: object) => Promise<void>)({ preventDefault: () => undefined });
    await view.flush();
  };
  const settle = async (view: View) => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    await view.flush();
  };
  const conversation = (view: View) => JSON.stringify(elements(find(view, "aria-busy")).map((element) => element.props));

  it("starts again at a new place, and drops an answer still on its way", async () => {
    mockPanel.geoContext = { lat: 47, lng: -121 };
    const view = open();
    await view.flush();
    await ask(view, "How steep is it?");
    asked[0].answer("Steep at the first place.");
    await settle(view);
    expect(conversation(view)).toContain("Steep at the first place.");
    await ask(view, "Any water?");

    mockPanel.geoContext = { lat: 48, lng: -120 };
    await view.flush();
    expect(conversation(view)).not.toMatch(/How steep|first place|Any water/);
    expect(find(view, "aria-busy").props["aria-busy"]).toBe(false);

    asked[1].answer("A creek at the first place.");
    await settle(view);
    expect(conversation(view)).not.toContain("first place");

    await ask(view, "And here?");
    expect(asked[2].body.messages.map((message) => message.content)).toEqual(["And here?"]);
    asked[2].answer("Flat here.");
    await settle(view);
    expect(conversation(view)).toContain("Flat here.");
  });

  it("keeps the conversation while the same place's readings come in", async () => {
    mockPanel.geoContext = { lat: 47, lng: -121 };
    const view = open();
    await view.flush();
    await ask(view, "How steep is it?");
    mockPanel.geoContext = { lat: 47, lng: -121 };
    asked[0].answer("Steep.");
    await settle(view);
    expect(conversation(view)).toMatch(/How steep is it\?.*Steep\./);
  });
});
