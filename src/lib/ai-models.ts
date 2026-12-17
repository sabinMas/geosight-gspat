/**
 * One place for the hosted model IDs GeoSight calls.
 *
 * Cerebras retired llama3.1-8b on 2026-05-27 and recommends gpt-oss-120b.
 * Google retired gemini-2.0-flash (June 2026) and text-embedding-004 (Jan 2026).
 * Every ID can be overridden with an env var so a future retirement is a
 * config change, not a code change.
 */

export const CEREBRAS_MODEL = process.env.CEREBRAS_MODEL?.trim() || "gpt-oss-120b";

export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.6-flash";

export const GEMINI_EMBEDDING_MODELS = [
  process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-2",
  "gemini-embedding-001",
] as const;

/** gpt-oss models spend part of the token budget on reasoning; keep it short. */
export function cerebrasExtraParams(model: string): Record<string, unknown> {
  return model.startsWith("gpt-oss") ? { reasoning_effort: "low" } : {};
}
