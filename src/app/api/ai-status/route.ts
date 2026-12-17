import { NextRequest, NextResponse } from "next/server";
import { AGENT_CONFIGS } from "@/lib/agents/agent-config";
import { getAvailableCerebrasKeys } from "@/lib/groq";
import { CEREBRAS_MODEL } from "@/lib/ai-models";
import {
  applyRateLimit,
  createRateLimitResponse,
  rateLimitHeaders,
} from "@/lib/request-guards";

function hasConfiguredEnv(envName: string) {
  return Boolean(process.env[envName]?.trim());
}

const CEREBRAS_KEY_VARS = ["CEREBRAS_API_KEY", "CEREBRAS_API_KEY_2", "CEREBRAS_API_KEY_3"] as const;

function getCerebrasKeyCount() {
  return CEREBRAS_KEY_VARS.filter((v) => Boolean(process.env[v]?.trim())).length;
}

type CerebrasProbe = { reachable: boolean; authValid: boolean; lastError?: string };

const PROBE_TTL_MS = 5 * 60_000;
let cachedProbe: { at: number; result: CerebrasProbe } | null = null;

/**
 * Checks the key against Cerebras' model list instead of running a paid
 * completion, and keeps the answer for a few minutes so page loads don't
 * each hit the provider.
 */
async function probeCerebrasConnectivity(): Promise<CerebrasProbe> {
  if (cachedProbe && Date.now() - cachedProbe.at < PROBE_TTL_MS) {
    return cachedProbe.result;
  }
  const result = await runCerebrasProbe();
  cachedProbe = { at: Date.now(), result };
  return result;
}

async function runCerebrasProbe(): Promise<CerebrasProbe> {
  const keys = getAvailableCerebrasKeys();
  if (keys.length === 0) {
    return { reachable: false, authValid: false, lastError: "no_keys_configured" };
  }
  try {
    const response = await fetch("https://api.cerebras.ai/v1/models", {
      method: "GET",
      headers: { Authorization: `Bearer ${keys[0]}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 401 || response.status === 403) {
      return { reachable: true, authValid: false, lastError: `auth_failed_${response.status}` };
    }
    if (!response.ok) {
      return { reachable: true, authValid: false, lastError: `api_error_${response.status}` };
    }
    const body = (await response.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    const ids = body?.data?.map((m) => m.id).filter(Boolean) ?? [];
    if (ids.length > 0 && !ids.includes(CEREBRAS_MODEL)) {
      return { reachable: true, authValid: true, lastError: `model_not_listed_${CEREBRAS_MODEL}` };
    }
    return { reachable: true, authValid: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { reachable: false, authValid: false, lastError: msg.slice(0, 120) };
  }
}

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "ai-status", {
    windowMs: 60_000,
    maxRequests: 30,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const cerebrasKeyCount = getCerebrasKeyCount();
  const cerebrasConfigured = cerebrasKeyCount > 0;
  const agentStatuses = Object.fromEntries(
    Object.entries(AGENT_CONFIGS).map(([agentId, config]) => [
      agentId,
      {
        configured: hasConfiguredEnv(config.apiKeyEnv),
        provider: "cerebras",
        envKey: config.apiKeyEnv,
      },
    ]),
  );

  const cerebrasProbe = await probeCerebrasConnectivity();

  return NextResponse.json(
    {
      status: cerebrasProbe.authValid ? "ok" : "degraded",
      liveAnalysisAvailable: cerebrasProbe.authValid,
      analysisProviders: {
        cerebras: {
          configured: cerebrasConfigured,
          keyCount: cerebrasKeyCount,
          reachable: cerebrasProbe.reachable,
          authValid: cerebrasProbe.authValid,
          ...(cerebrasProbe.lastError ? { lastError: cerebrasProbe.lastError } : {}),
        },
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
