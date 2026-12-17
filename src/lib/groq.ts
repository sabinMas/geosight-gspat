import {
  AnalysisProviderError,
  AnalysisResult,
  normalizeProviderError,
} from "@/lib/analysis-provider";
import { AgentConfig, GeoSightContext } from "@/lib/agents/agent-config";
import { buildGroqAnalysisMessages } from "@/lib/geosight-assistant";
import { DEFAULT_PROFILE } from "@/lib/profiles";
import { CoreMessage } from "@/lib/rag/types";
import { AnalyzeRequestBody, MissionProfile } from "@/types";
import { CEREBRAS_MODEL, cerebrasExtraParams } from "@/lib/ai-models";

const CEREBRAS_BASE_URL = "https://api.cerebras.ai/v1/chat/completions";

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
function pickCerebrasKey(exclude?: string): string {
  const all = getAvailableCerebrasKeys();
  const pool = exclude ? all.filter((k) => k !== exclude) : all;
  const candidates = pool.length > 0 ? pool : all;
  if (candidates.length === 0) throw new AnalysisProviderError("groq", "missing_config");
  return candidates[Math.floor(Math.random() * candidates.length)];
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
        `[cerebras] compacted history: dropped ${capped.length - result.length} message(s) to fit context window`,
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
    `[cerebras] truncated message ${largestIdx} by ~${overflow} chars to fit context window`,
  );
  return result;
}

export async function runGroqAnalysis(
  payload: AnalyzeRequestBody,
  profile: MissionProfile = DEFAULT_PROFILE,
): Promise<AnalysisResult> {
  let apiKey = pickCerebrasKey();
  const model = resolveModel(profile.id);
  const rawMessages = await buildGroqAnalysisMessages(payload, profile);
  const messages = compactToBudget(rawMessages);

  const requestBody = JSON.stringify({
    model,
    temperature: 0.2,
    max_tokens: MAX_RESPONSE_TOKENS,
    ...cerebrasExtraParams(model),
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  });

  let response: Response;
  try {
    response = await fetch(CEREBRAS_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: requestBody,
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    throw normalizeProviderError(error, "groq");
  }

  // Retry once on rate-limit or quota exhaustion with a different key from the pool.
  // 429 = rate limited; 402 = quota/billing limit — both may clear on a different key.
  if (response.status === 429 || response.status === 402) {
    apiKey = pickCerebrasKey(apiKey);
    try {
      response = await fetch(CEREBRAS_BASE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: requestBody,
        signal: AbortSignal.timeout(25_000),
      });
    } catch (error) {
      throw normalizeProviderError(error, "groq");
    }
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    console.warn(
      `[cerebras json] status=${response.status} model=${model} body=${bodyText.slice(0, 400)}`,
    );
    throw normalizeProviderError({ status: response.status }, "groq");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    throw normalizeProviderError(error, "groq");
  }

  const content =
    (json as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new AnalysisProviderError("groq", "empty_response");
  }

  return {
    response: content,
    model: (json as { model?: string }).model ?? model,
  };
}

export async function runGroqAnalysisStream(
  payload: AnalyzeRequestBody,
  profile: MissionProfile = DEFAULT_PROFILE,
): Promise<ReadableStream<Uint8Array>> {
  let apiKey = pickCerebrasKey();
  const model = resolveModel(profile.id);
  const rawMessages = await buildGroqAnalysisMessages(payload, profile);
  const messages = compactToBudget(rawMessages);

  const requestBody = JSON.stringify({
    model,
    temperature: 0.2,
    max_tokens: MAX_RESPONSE_TOKENS,
    ...cerebrasExtraParams(model),
    stream: true,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  });

  let response = await fetch(CEREBRAS_BASE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: requestBody,
    signal: AbortSignal.timeout(25_000),
  });

  // Retry once on rate-limit or quota exhaustion with a different key from the pool.
  if (response.status === 429 || response.status === 402) {
    apiKey = pickCerebrasKey(apiKey);
    response = await fetch(CEREBRAS_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: requestBody,
      signal: AbortSignal.timeout(25_000),
    });
  }

  if (!response.ok || !response.body) {
    const bodyText = await response.text().catch(() => "");
    console.error(
      `[cerebras stream] FAILED status=${response.status} model=${model} key_prefix=${apiKey.slice(0, 8)}... body=${bodyText.slice(0, 400)}`,
    );
    throw normalizeProviderError({ status: response.status }, "groq");
  }

  const encoder = new TextEncoder();
  const reader = response.body.getReader();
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
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const data = line.slice(6).trim();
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
  let apiKey = pickCerebrasKey();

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
  const messages = compactToBudget(rawMessages);

  const requestBody = JSON.stringify({
    model: config.model,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    ...cerebrasExtraParams(config.model),
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
  });

  let response: Response;
  try {
    response = await fetch(CEREBRAS_BASE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: requestBody,
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    throw normalizeProviderError(error, "groq");
  }

  if (response.status === 429 || response.status === 402) {
    apiKey = pickCerebrasKey(apiKey);
    try {
      response = await fetch(CEREBRAS_BASE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: requestBody,
        signal: AbortSignal.timeout(25_000),
      });
    } catch (error) {
      throw normalizeProviderError(error, "groq");
    }
  }

  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    console.warn(
      `[cerebras agent:${config.id}] status=${response.status} body=${bodyText.slice(0, 400)}`,
    );
    throw normalizeProviderError({ status: response.status }, "groq");
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    throw normalizeProviderError(error, "groq");
  }

  const content =
    (json as { choices?: { message?: { content?: string } }[] })
      .choices?.[0]?.message?.content?.trim();
  if (!content) throw new AnalysisProviderError("groq", "empty_response");

  return {
    response: content,
    model: (json as { model?: string }).model ?? config.model,
  };
}
