import { NextRequest, NextResponse } from "next/server";
import { AGENT_CONFIGS } from "@/lib/agents/agent-config";
import { getAvailableCerebrasKeys, getGeminiChatKey } from "@/lib/groq";
import { CEREBRAS_MODEL, GEMINI_MODEL } from "@/lib/ai-models";
import {
  applyRateLimit,
  createRateLimitResponse,
  rateLimitHeaders,
} from "@/lib/request-guards";

type ProviderProbe = {
  configured: boolean;
  reachable: boolean;
  authValid: boolean;
  lastError?: string;
};

const PROBE_TTL_MS = 5 * 60_000;
const probeCache = new Map<string, { at: number; result: ProviderProbe }>();

/**
 * Checks a key against the provider's model list instead of running a paid
 * completion, and keeps the answer for a few minutes so page loads don't
 * each hit the provider.
 */
async function cachedProbe(name: string, run: () => Promise<ProviderProbe>) {
  const hit = probeCache.get(name);
  if (hit && Date.now() - hit.at < PROBE_TTL_MS) return hit.result;
  const result = await run();
  probeCache.set(name, { at: Date.now(), result });
  return result;
}

async function probeModelList(
  url: string,
  key: string | null,
  model: string,
): Promise<ProviderProbe> {
  if (!key) {
    return { configured: false, reachable: false, authValid: false, lastError: "no_keys_configured" };
  }
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 401 || response.status === 403) {
      return { configured: true, reachable: true, authValid: false, lastError: `auth_failed_${response.status}` };
    }
    if (!response.ok) {
      return { configured: true, reachable: true, authValid: false, lastError: `api_error_${response.status}` };
    }
    const body = (await response.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    // Gemini lists ids as "models/<name>"; Cerebras lists the bare name.
    const ids = (body?.data?.map((m) => m.id).filter(Boolean) ?? []).map((id) =>
      String(id).replace(/^models\//, ""),
    );
    if (ids.length > 0 && !ids.includes(model)) {
      return { configured: true, reachable: true, authValid: true, lastError: `model_not_listed_${model}` };
    }
    return { configured: true, reachable: true, authValid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { configured: true, reachable: false, authValid: false, lastError: msg.slice(0, 120) };
  }
}

type ChatProbe = { model: string; api: "openai" | "native"; ok: boolean; status?: number; ms: number; detail?: string };

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";

async function timedPost(url: string, headers: Record<string, string>, body: unknown) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text().catch(() => "");
    return { status: response.status, ok: response.ok, text, ms: Date.now() - started };
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { status: undefined, ok: false, text: msg, ms: Date.now() - started };
  }
}

/**
 * Tiny real completions, run only when asked with ?probe=chat, to show
 * which Gemini model and API answer and how fast. Cached like the
 * model-list probe so it can't be used to spend the key.
 */
async function probeGeminiChat(): Promise<{ flashModels: string[]; results: ChatProbe[] }> {
  const key = getGeminiChatKey();
  if (!key) return { flashModels: [], results: [] };

  const list = await fetch(`${GEMINI_API}/openai/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8_000),
  })
    .then((r) => r.json() as Promise<{ data?: { id?: string }[] }>)
    .catch(() => ({ data: [] as { id?: string }[] }));
  const ids = (list.data ?? []).map((m) => String(m.id ?? "").replace(/^models\//, ""));
  const flashModels = ids.filter((id) => id.includes("flash")).slice(0, 20);
  const candidates = [
    GEMINI_MODEL,
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ].filter(
    (id, i, all) => ids.includes(id) && all.indexOf(id) === i,
  );

  const prompt = "Reply with the single word OK.";
  const jobs = candidates.flatMap((model) => [
    timedPost(
      `${GEMINI_API}/openai/chat/completions`,
      { Authorization: `Bearer ${key}` },
      { model, max_tokens: 512, messages: [{ role: "user", content: prompt }] },
    ).then((r): ChatProbe => ({
      model,
      api: "openai",
      ok: r.ok,
      status: r.status,
      ms: r.ms,
      detail: r.text.slice(0, 160),
    })),
    timedPost(
      `${GEMINI_API}/models/${model}:generateContent`,
      { "x-goog-api-key": key },
      { contents: [{ role: "user", parts: [{ text: prompt }] }] },
    ).then((r): ChatProbe => ({
      model,
      api: "native",
      ok: r.ok,
      status: r.status,
      ms: r.ms,
      detail: r.text.slice(0, 160),
    })),
  ]);
  return { flashModels, results: await Promise.all(jobs) };
}

const chatProbeCache: {
  at: number;
  result: Awaited<ReturnType<typeof probeGeminiChat>> | null;
} = { at: 0, result: null };

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "ai-status", {
    windowMs: 60_000,
    maxRequests: 30,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const cerebrasKeys = getAvailableCerebrasKeys();
  const [cerebras, gemini] = await Promise.all([
    cachedProbe("cerebras", () =>
      probeModelList("https://api.cerebras.ai/v1/models", cerebrasKeys[0] ?? null, CEREBRAS_MODEL),
    ),
    cachedProbe("gemini", () =>
      probeModelList(
        "https://generativelanguage.googleapis.com/v1beta/openai/models",
        getGeminiChatKey(),
        GEMINI_MODEL,
      ),
    ),
  ]);

  let geminiChat: Awaited<ReturnType<typeof probeGeminiChat>> | null | undefined;
  if (request.nextUrl.searchParams.get("probe") === "chat") {
    if (Date.now() - chatProbeCache.at > PROBE_TTL_MS) {
      chatProbeCache.result = await probeGeminiChat();
      chatProbeCache.at = Date.now();
    }
    geminiChat = chatProbeCache.result;
  }

  const usable = (p: ProviderProbe) => p.authValid && !p.lastError?.startsWith("model_not_listed");
  const activeProvider = usable(cerebras) ? "cerebras" : usable(gemini) ? "gemini" : null;
  const liveAnalysisAvailable = activeProvider !== null;

  const agentStatuses = Object.fromEntries(
    Object.entries(AGENT_CONFIGS).map(([agentId]) => [
      agentId,
      { configured: liveAnalysisAvailable, provider: activeProvider ?? "none" },
    ]),
  );

  return NextResponse.json(
    {
      status: liveAnalysisAvailable ? "ok" : "degraded",
      liveAnalysisAvailable,
      activeProvider,
      analysisProviders: {
        cerebras: { ...cerebras, keyCount: cerebrasKeys.length },
        gemini: { ...gemini, model: GEMINI_MODEL, ...(geminiChat ? { chatProbe: geminiChat } : {}) },
      },
      agents: agentStatuses,
    },
    {
      headers: {
        ...rateLimitHeaders(rateLimit),
        "Cache-Control": "no-store",
      },
    },
  );
}
