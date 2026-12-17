import {
  AnalysisProviderError,
  AnalysisProviderName,
  AnalysisResult,
  normalizeProviderError,
} from "@/lib/analysis-provider";
import { AgentConfig, GeoSightContext } from "@/lib/agents/agent-config";
import { buildGroqAnalysisMessages } from "@/lib/geosight-assistant";
import { DEFAULT_PROFILE } from "@/lib/profiles";
import { CoreMessage } from "@/lib/rag/types";
import { AnalyzeRequestBody, MissionProfile } from "@/types";
import { CEREBRAS_MODEL, GEMINI_CHAT_MODELS, cerebrasExtraParams } from "@/lib/ai-models";

const CEREBRAS_BASE_URL = "https://api.cerebras.ai/v1/chat/completions";
// Gemini's OpenAI-compatible endpoint takes the same request and SSE shape.
const GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

// gpt-oss-120b is Cerebras' production model (free tier: 65K context).
// Override with the CEREBRAS_MODEL env var.
const DEFAULT_MODEL = CEREBRAS_MODEL;

// We stay well under the free-tier window so a request never hits the limit,
// and leave room for the response plus the model's short reasoning pass.
const MAX_INPUT_CHARS = 48_000;
// Response cap includes reasoning tokens on gpt-oss. ~1200 leaves room for
// 4-5 short paragraphs after a low-effort reasoning pass. Override via env.
const MAX_RESPONSE_TOKENS = Number(process.env.CEREBRAS_MAX_TOKENS) || 1200;
// Per-message hard ceiling so a single huge message can't dominate.
const PER_MESSAGE_HARD_CAP = 24_000;

const PROFILE_MODEL_MAP: Record<string, string> = {
  "data-center": DEFAULT_MODEL,
  hiking: DEFAULT_MODEL,
  "home-buying": DEFAULT_MODEL,
  "site-development": DEFAULT_MODEL,
  commercial: DEFAULT_MODEL,
};

// Key pool — add CEREBRAS_API_KEY_2 / _3 in Vercel for higher throughput.
// Each key has its own rate-limit bucket, so pooling multiplies TPM capacity.
const CEREBRAS_KEY_VARS = ["CEREBRAS_API_KEY", "CEREBRAS_API_KEY_2", "CEREBRAS_API_KEY_3"] as const;

export function getAvailableCerebrasKeys(): string[] {
  return CEREBRAS_KEY_VARS
    .map((v) => process.env[v]?.trim())
    .filter((k): k is string => Boolean(k));
}

// Random selection distributes load across keys; safe for serverless (no shared state).
// Pass `exclude` on retry to avoid reusing the same key that just returned 429.
function pickKey(keys: string[], exclude?: string): string | null {
  const pool = exclude ? keys.filter((k) => k !== exclude) : keys;
  const candidates = pool.length > 0 ? pool : keys;
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function getGeminiChatKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}

// ---------------------------------------------------------------------------
// Provider chain
//
// Chat tries each configured provider in order: Cerebras first when it has
// keys, then Gemini. A provider that rejects its key is skipped for a while
// so every request doesn't pay for a call we know will fail. When none
// works, callers get an AnalysisProviderError and show the built-in summary.
// ---------------------------------------------------------------------------

type ChatProviderId = "cerebras" | "gemini";

type ChatProvider = {
  id: ChatProviderId;
  errorName: AnalysisProviderName;
  url: string;
  keys: string[];
  model: (requested?: string) => string;
  extraParams: (model: string) => Record<string, unknown>;
  // Gemini counts its thinking tokens against max_tokens, so give it room.
  maxTokens: (requested: number) => number;
};

const AUTH_FAILURE_COOLDOWN_MS = 10 * 60_000;
const authFailedAt = new Map<ChatProviderId, number>();

export function resetProviderCooldowns() {
  authFailedAt.clear();
}

function inCooldown(id: ChatProviderId) {
  const at = authFailedAt.get(id);
  return at != null && Date.now() - at < AUTH_FAILURE_COOLDOWN_MS;
}

export function getChatProviders(): ChatProvider[] {
  const providers: ChatProvider[] = [];
  const cerebrasKeys = getAvailableCerebrasKeys();
  if (cerebrasKeys.length > 0) {
    providers.push({
      id: "cerebras",
      errorName: "groq",
      url: CEREBRAS_BASE_URL,
      keys: cerebrasKeys,
      model: (requested) => requested ?? DEFAULT_MODEL,
      extraParams: cerebrasExtraParams,
      maxTokens: (requested) => requested,
    });
  }
  const geminiKey = getGeminiChatKey();
  if (geminiKey) {
    // One entry per model: a busy or retired model falls through to the next.
    for (const geminiModel of GEMINI_CHAT_MODELS) {
      providers.push({
        id: "gemini",
        errorName: "gemini",
        url: GEMINI_BASE_URL,
        keys: [geminiKey],
        model: () => geminiModel,
        // Gemini 3 thinks at "high" by default, which can take longer than a
        // serverless request allows. Low keeps answers quick.
        extraParams: () => ({ reasoning_effort: "low" }),
        maxTokens: (requested) => Math.max(requested, 4096),
      });
    }
  }
  return providers;
}

/** Providers worth trying now: configured, and not recently rejected. */
function activeProviders(): ChatProvider[] {
  const all = getChatProviders();
  const ready = all.filter((p) => !inCooldown(p.id));
  // If every provider is cooling down, try them anyway: a key may be fixed.
  return ready.length > 0 ? ready : all;
}

// Each attempt gets at most this long to start answering, and the whole
// chain stays inside the route's time limit.
const ATTEMPT_TIMEOUT_MS = 12_000;
const CHAIN_BUDGET_MS = 50_000;
const MIN_ATTEMPT_MS = 4_000;

type ChatRequest = {
  messages: CoreMessage[];
  temperature: number;
  maxTokens: number;
  requestedModel?: string;
  stream?: boolean;
  logLabel: string;
};

async function postToProvider(
  provider: ChatProvider,
  request: ChatRequest,
  deadline: number,
) {
  const model = provider.model(request.requestedModel);
  const body = JSON.stringify({
    model,
    temperature: request.temperature,
    max_tokens: provider.maxTokens(request.maxTokens),
    ...provider.extraParams(model),
    ...(request.stream ? { stream: true } : {}),
    messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
  });

  const send = async (key: string) => {
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) {
      throw new AnalysisProviderError(provider.errorName, "out_of_time");
    }
    const controller = new AbortController();
    // Abort if the provider hasn't started answering in time. Once headers
    // arrive, a stream may keep going until the overall deadline.
    let timer = setTimeout(() => controller.abort(), Math.min(ATTEMPT_TIMEOUT_MS, remaining));
    try {
      const response = await fetch(provider.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), Math.max(deadline - Date.now(), 1_000));
      // Let the body timer go once the caller has finished reading.
      (timer as { unref?: () => void }).unref?.();
      return response;
    } catch (error) {
      clearTimeout(timer);
      throw normalizeProviderError(error, provider.errorName);
    }
  };

  let key = pickKey(provider.keys);
  if (!key) throw new AnalysisProviderError(provider.errorName, "missing_config");
  let response = await send(key);

  // Retry once on rate-limit or quota exhaustion with another key from the pool.
  if ((response.status === 429 || response.status === 402) && provider.keys.length > 1) {
    key = pickKey(provider.keys, key) ?? key;
    response = await send(key);
  }

  if (!response.ok || (request.stream && !response.body)) {
    const bodyText = await response.text().catch(() => "");
    console.warn(
      `[${provider.id} ${request.logLabel}] status=${response.status} model=${model} body=${bodyText.slice(0, 300)}`,
    );
    if (response.status === 401 || response.status === 403) {
      authFailedAt.set(provider.id, Date.now());
    }
    throw normalizeProviderError({ status: response.status }, provider.errorName);
  }

  return { response, model };
}

/**
 * Runs the request against each provider until one answers. Throws the last
 * error when none does, or missing_config when no provider is set up.
 */
async function withProviderChain<T>(
  run: (provider: ChatProvider, deadline: number) => Promise<T>,
): Promise<T> {
  const deadline = Date.now() + CHAIN_BUDGET_MS;
  const providers = activeProviders();
  if (providers.length === 0) {
    throw new AnalysisProviderError("groq", "missing_config");
  }
  let lastError: unknown;
  // A rejected key fails the same way for every model on that provider.
  const rejected = new Set<ChatProviderId>();
  for (const provider of providers) {
    if (rejected.has(provider.id)) continue;
    try {
      if (deadline - Date.now() < MIN_ATTEMPT_MS) break;
      return await run(provider, deadline);
    } catch (error) {
      lastError = error;
      if (
        error instanceof AnalysisProviderError &&
        (error.status === 401 || error.status === 403)
      ) {
        rejected.add(provider.id);
      }
      console.warn(
        `[ai] ${provider.id}/${provider.model()} failed (${
          error instanceof AnalysisProviderError ? `${error.category}${error.status ? ` ${error.status}` : ""}` : "error"
        }), trying next if any`,
      );
    }
  }
  throw lastError
    ? normalizeProviderError(lastError, providers[providers.length - 1].errorName)
    : new AnalysisProviderError("groq", "out_of_time");
}

async function completeJson(request: ChatRequest): Promise<AnalysisResult> {
  return withProviderChain(async (provider, deadline) => {
    const { response, model } = await postToProvider(provider, request, deadline);
    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      throw normalizeProviderError(error, provider.errorName);
    }
    const content = (
      json as { choices?: { message?: { content?: string } }[] }
    ).choices?.[0]?.message?.content?.trim();
    if (!content) throw new AnalysisProviderError(provider.errorName, "empty_response");
    return { response: content, model: (json as { model?: string }).model ?? model };
  });
}

function resolveModel(profileId: string) {
  return PROFILE_MODEL_MAP[profileId] ?? DEFAULT_MODEL;
}

function totalChars(messages: CoreMessage[]) {
  return messages.reduce((n, m) => n + (m.content?.length ?? 0), 0);
}

/**
 * Final safety net before sending to Cerebras. Builders already trim
 * aggressively; this catches edge cases where total still exceeds the
 * model's context window. Strategy:
 *  1. Hard-cap any single message at PER_MESSAGE_HARD_CAP.
 *  2. If still over budget, drop conversation history (non-system) from
 *     the oldest end until we fit.
 *  3. If still over, truncate the largest non-system message.
 */
function compactToBudget(messages: CoreMessage[]): CoreMessage[] {
  const capped = messages.map((m) =>
    m.content && m.content.length > PER_MESSAGE_HARD_CAP
      ? { ...m, content: `${m.content.slice(0, PER_MESSAGE_HARD_CAP - 1)}…` }
      : m,
  );

  if (totalChars(capped) <= MAX_INPUT_CHARS) return capped;

  // Drop oldest non-system messages first.
  const result = [...capped];
  while (totalChars(result) > MAX_INPUT_CHARS) {
    // Never drop the final message: it carries the current question.
    const dropIdx = result.findIndex((m, i) => m.role !== "system" && i < result.length - 1);
    if (dropIdx === -1) break;
    result.splice(dropIdx, 1);
  }

  if (totalChars(result) <= MAX_INPUT_CHARS) {
    if (result.length !== capped.length) {
      console.warn(
        `[ai] compacted history: dropped ${capped.length - result.length} message(s) to fit context window`,
      );
    }
    return result;
  }

  // Last resort: truncate the largest message.
  const largestIdx = result.reduce(
    (best, m, i) => (m.content.length > result[best].content.length ? i : best),
    0,
  );
  const overflow = totalChars(result) - MAX_INPUT_CHARS;
  const target = result[largestIdx];
  result[largestIdx] = {
    ...target,
    content: `${target.content.slice(0, Math.max(500, target.content.length - overflow - 16))}\n…[truncated]`,
  };
  console.warn(
    `[ai] truncated message ${largestIdx} by ~${overflow} chars to fit context window`,
  );
  return result;
}

export async function runGroqAnalysis(
  payload: AnalyzeRequestBody,
  profile: MissionProfile = DEFAULT_PROFILE,
): Promise<AnalysisResult> {
  const rawMessages = await buildGroqAnalysisMessages(payload, profile);
  return completeJson({
    messages: compactToBudget(rawMessages),
    temperature: 0.2,
    maxTokens: MAX_RESPONSE_TOKENS,
    requestedModel: resolveModel(profile.id),
    logLabel: "json",
  });
}

export async function runGroqAnalysisStream(
  payload: AnalyzeRequestBody,
  profile: MissionProfile = DEFAULT_PROFILE,
): Promise<ReadableStream<Uint8Array>> {
  const rawMessages = await buildGroqAnalysisMessages(payload, profile);
  const request: ChatRequest = {
    messages: compactToBudget(rawMessages),
    temperature: 0.2,
    maxTokens: MAX_RESPONSE_TOKENS,
    requestedModel: resolveModel(profile.id),
    stream: true,
    logLabel: "stream",
  };

  const response = await withProviderChain(
    async (provider, deadline) => (await postToProvider(provider, request, deadline)).response,
  );
  return sseToTextStream(response.body!);
}

/** Turns an OpenAI-style SSE body into a plain text stream of deltas. */
export function sseToTextStream(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const reader = body.getReader();
  const decoder = new TextDecoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trimEnd();
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") {
              controller.close();
              return;
            }
            try {
              const parsed = JSON.parse(data) as {
                choices?: { delta?: { content?: string } }[];
              };
              const delta = parsed.choices?.[0]?.delta?.content ?? "";
              if (delta) controller.enqueue(encoder.encode(delta));
            } catch {
              // skip malformed SSE lines
            }
          }
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}

export async function runAgentAnalysis(
  config: AgentConfig,
  userMessage: string,
  context: GeoSightContext,
): Promise<AnalysisResult> {
  const contextLines: string[] = [];
  if (context.lat != null && context.lng != null) {
    contextLines.push(`Location: ${context.lat.toFixed(4)}, ${context.lng.toFixed(4)}`);
  }
  if (context.profile) contextLines.push(`Mission profile: ${context.profile}`);
  if (typeof context.score === "number") {
    contextLines.push(`Site score: ${Math.round(context.score)}/100`);
  }
  if (context.dataBundle) {
    contextLines.push(`Data bundle:\n${JSON.stringify(context.dataBundle)}`);
  }
  // Question first, data after: if the budget forces a cut, it trims the
  // tail of the data bundle, never the user's question.
  const contextBlock = contextLines.length ? `\n---\nContext:\n${contextLines.join("\n")}` : "";

  const rawMessages: CoreMessage[] = [
    { role: "system", content: config.systemPrompt },
    { role: "user", content: `Question: ${userMessage.trim()}${contextBlock}` },
  ];

  return completeJson({
    messages: compactToBudget(rawMessages),
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    requestedModel: config.model,
    logLabel: `agent:${config.id}`,
  });
}
