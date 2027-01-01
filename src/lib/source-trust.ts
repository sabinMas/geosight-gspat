import { DataSourceMeta } from "@/types";

export type TrustPanelTone =
  | "ready"
  | "partial"
  | "unavailable"
  | "estimated"
  | "cached";

export interface TrustPanelSummary {
  tone: TrustPanelTone;
  badgeLabel: string;
  title: string;
  description: string;
}

export type GeneratedTrustMode = "live" | "fallback" | "deterministic";

function normalizeSources(sources: Array<DataSourceMeta | null | undefined>) {
  return sources.filter((source): source is DataSourceMeta => Boolean(source));
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function buildBadgeLabel(sources: DataSourceMeta[]) {
  const liveCount = sources.filter((source) => source.status === "live").length;
  const derivedCount = sources.filter((source) => source.status === "derived").length;
  const limitedCount = sources.filter((source) => source.status === "limited").length;
  const unavailableCount = sources.filter((source) => source.status === "unavailable").length;

  return [
    liveCount ? pluralize(liveCount, "live source") : null,
    derivedCount ? pluralize(derivedCount, "worked-out reading") : null,
    limitedCount ? pluralize(limitedCount, "limited source") : null,
    unavailableCount ? pluralize(unavailableCount, "missing source") : null,
  ]
    .filter(Boolean)
    .join(" / ");
}

function formatSourceNames(sources: DataSourceMeta[]) {
  if (sources.length === 0) {
    return "";
  }

  if (sources.length === 1) {
    return sources[0].label;
  }

  if (sources.length === 2) {
    return `${sources[0].label} and ${sources[1].label}`;
  }

  return `${sources
    .slice(0, -1)
    .map((source) => source.label)
    .join(", ")}, and ${sources[sources.length - 1].label}`;
}

export function summarizeSourceTrust(
  rawSources: Array<DataSourceMeta | null | undefined>,
  subject = "this view",
): TrustPanelSummary {
  const sources = normalizeSources(rawSources);

  if (sources.length === 0) {
    return {
      tone: "unavailable",
      badgeLabel: "Source unknown",
      title: `${subject}: the source isn't known yet`,
      description:
        "The card may still show something, but where it came from hasn't loaded.",
    };
  }

  const liveSources = sources.filter((source) => source.status === "live");
  const derivedSources = sources.filter((source) => source.status === "derived");
  const limitedSources = sources.filter((source) => source.status === "limited");
  const unavailableSources = sources.filter((source) => source.status === "unavailable");
  const badgeLabel = buildBadgeLabel(sources);

  if (unavailableSources.length === sources.length) {
    return {
      tone: "unavailable",
      badgeLabel,
      title: `${subject}: no source answered`,
      description:
        "The gap is shown instead of a made-up reading. No data here doesn't mean nothing is there.",
    };
  }

  if (limitedSources.length > 0 || unavailableSources.length > 0) {
    const constrainedSources = [...limitedSources, ...unavailableSources];
    return {
      tone: "partial",
      badgeLabel,
      title: `${subject}: some readings are missing`,
      description: `${formatSourceNames(
        constrainedSources,
      )} gave little or nothing here. Use this card as a first look, not the last word.`,
    };
  }

  if (liveSources.length === 0 && derivedSources.length > 0) {
    return {
      tone: "ready",
      badgeLabel,
      title: `${subject}: worked out from live readings`,
      description:
        "These numbers were worked out from live or recent readings. No single source gave them as they are.",
    };
  }

  if (derivedSources.length > 0) {
    return {
      tone: "ready",
      badgeLabel,
      title: `${subject}: live readings, and some worked out from them`,
      description:
        "Each source below says which kind it is.",
    };
  }

  return {
    tone: "ready",
    badgeLabel,
    title: `${subject}: live data`,
    description:
      "These readings came straight from the sources for this place.",
  };
}

export function summarizeGeneratedTrust(
  mode: GeneratedTrustMode,
  rawSources: Array<DataSourceMeta | null | undefined>,
  subject: string,
): TrustPanelSummary {
  const sources = normalizeSources(rawSources);
  const sourceSummary = summarizeSourceTrust(sources, subject);

  if (mode === "fallback") {
    return {
      tone: "estimated",
      badgeLabel: "Built-in summary",
      title: `${subject}: written without AI`,
      description:
        "AI wasn't available, so this was put together from the readings for this place. Use it as a first look.",
    };
  }

  if (mode === "deterministic") {
    return {
      tone: "estimated",
      badgeLabel: "Built-in summary",
      title: `${subject}: written by fixed rules`,
      description:
        "This was put together from the readings for this place by fixed rules, without AI.",
    };
  }

  return {
    tone: sourceSummary.tone,
    badgeLabel: sourceSummary.badgeLabel || "Written by AI",
    title: `${subject}: written by AI from the readings here`,
    description:
      sourceSummary.tone === "partial"
        ? `${sourceSummary.description} Keep those gaps in mind when you read the answer.`
        : "The AI was given the readings for this place and told to say what's missing. It can still be wrong, so check anything that matters.",
  };
}
