import { AnalysisProviderError } from "@/lib/analysis-provider";
import { getAgentConfig } from "@/lib/agents/agent-config";
import { resetProviderCooldowns, runAgentAnalysis } from "@/lib/groq";

const KEY_VARS = ["CEREBRAS_API_KEY", "CEREBRAS_API_KEY_2", "CEREBRAS_API_KEY_3", "GEMINI_API_KEY"];

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function okReply(text: string, model = "test-model") {
  return jsonResponse(200, { model, choices: [{ message: { content: text } }] });
}

describe("AI provider chain", () => {
  const saved: Record<string, string | undefined> = {};
  const realFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    for (const name of KEY_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    resetProviderCooldowns();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    for (const name of KEY_VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  const agent = getAgentConfig("geo-analyst");

  it("reports missing config when no provider key is set", async () => {
    await expect(runAgentAnalysis(agent, "Is this slope steep?", {})).rejects.toMatchObject({
      category: "missing_config",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses Gemini when it is the only provider", async () => {
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock.mockResolvedValueOnce(okReply("From Gemini", "gemini-x"));

    const result = await runAgentAnalysis(agent, "Is this slope steep?", {});

    expect(result.response).toBe("From Gemini");
    expect(fetchMock.mock.calls[0][0]).toContain("generativelanguage.googleapis.com");
  });

  it("falls through to Gemini when Cerebras rejects its key, then skips Cerebras", async () => {
    process.env.CEREBRAS_API_KEY = "cerebras-bad";
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: "bad key" }))
      .mockResolvedValueOnce(okReply("From Gemini"))
      .mockResolvedValueOnce(okReply("Gemini again"));

    const first = await runAgentAnalysis(agent, "First question", {});
    expect(first.response).toBe("From Gemini");
    expect(fetchMock.mock.calls[0][0]).toContain("cerebras.ai");

    const second = await runAgentAnalysis(agent, "Second question", {});
    expect(second.response).toBe("Gemini again");
    // Cerebras is cooling down after the 401, so only Gemini was called.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toContain("generativelanguage.googleapis.com");
  });

  it("moves to the next Gemini model when one is busy", async () => {
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock
      .mockResolvedValueOnce(jsonResponse(503, { error: "high demand" }))
      .mockResolvedValueOnce(okReply("From the second model"));

    const result = await runAgentAnalysis(agent, "Question", {});

    expect(result.response).toBe("From the second model");
    const firstModel = JSON.parse(fetchMock.mock.calls[0][1].body).model;
    const secondModel = JSON.parse(fetchMock.mock.calls[1][1].body).model;
    expect(firstModel).not.toBe(secondModel);
  });

  it("throws a provider error when every provider fails", async () => {
    process.env.CEREBRAS_API_KEY = "cerebras-bad";
    process.env.GEMINI_API_KEY = "gemini-bad";
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, {}))
      .mockResolvedValueOnce(jsonResponse(403, {}));

    await expect(runAgentAnalysis(agent, "Question", {})).rejects.toBeInstanceOf(
      AnalysisProviderError,
    );
    // A rejected Gemini key isn't retried on every Gemini model.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
