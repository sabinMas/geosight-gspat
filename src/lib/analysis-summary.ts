import { GeodataResult, MissionProfile, SiteFactorScore, SiteScore } from "@/types";

export interface RankedFactorInsight extends SiteFactorScore {
  score: number;
  impact: number;
  gap: number;
  maxImpact: number;
  weightPercent: number;
  shortDetail: string;
}

export interface AnalysisOverview {
  tone: "loading" | "ready" | "partial" | "cached" | "estimated" | "unavailable" | "error";
  confidenceLabel: string;
  summary: string;
  statusDetail: string;
  strengths: string[];
  watchouts: string[];
  dataGaps: string[];
  trustNotes: string[];
  nextSteps: string[];
  /** 0–1 fraction of score weight backed by proxy heuristics. */
  proxyWeight: number;
}

function evidenceTag(kind: string | undefined): string {
  if (kind === "direct_live") return " · from live data";
  if (kind === "derived_live") return " · worked out from live data";
  if (kind === "proxy") return " · estimated";
  return "";
}

function trimDetail(detail: string, maxLength: number = 110) {
  const sentence = detail.split(". ")[0]?.trim() ?? detail.trim();
  if (sentence.length <= maxLength) {
    return sentence.endsWith(".") ? sentence : `${sentence}.`;
  }

  const shortened = `${sentence.slice(0, maxLength).trimEnd()}...`;
  return shortened.endsWith(".") ? shortened : `${shortened}`;
}

/** What to say about the part of the score that has no direct measurement behind it. */
export function describeStandIn(proxyWeight: number): string {
  return `${Math.round(proxyWeight * 100)}% of the score is a rough stand-in, not a direct measure of what it's named for.`;
}

/** The factors that had data, with what each adds. Ones without data add and cost nothing. */
export function rankFactorInsights(score: SiteScore | null): RankedFactorInsight[] {
  if (!score) {
    return [];
  }

  return score.factors.flatMap((factor) => {
    if (factor.score === null) return [];
    const maxImpact = Number((factor.weight * 100).toFixed(1));
    const impact = Number((factor.score * factor.weight).toFixed(1));
    const gap = Number((maxImpact - impact).toFixed(1));

    return {
      ...factor,
      score: factor.score,
      impact,
      gap,
      maxImpact,
      weightPercent: Math.round(factor.weight * 100),
      shortDetail: trimDetail(factor.detail),
    };
  });
}

function formatFactorPhrase(factor: RankedFactorInsight | undefined) {
  if (!factor) return "what could be checked";
  const tag = factor.evidenceKind === "proxy" ? " (estimated)" : "";
  return `${factor.label.toLowerCase()}${tag}`;
}

function buildSummaryFromScore(score: SiteScore, ranked: RankedFactorInsight[]) {
  const strongest = [...ranked].sort((a, b) => b.impact - a.impact)[0];
  const secondStrongest = [...ranked].sort((a, b) => b.impact - a.impact)[1];
  const biggestConstraint = [...ranked].sort((a, b) => b.gap - a.gap)[0];

  if (score.total === null) {
    return score.recommendation;
  }

  if (score.total >= 80) {
    return `This place scores well. What helps most: ${formatFactorPhrase(
      strongest,
    )} and ${formatFactorPhrase(secondStrongest)}. What holds it back most: ${formatFactorPhrase(
      biggestConstraint,
    )}.`;
  }

  if (score.total >= 65) {
    return `This place scores fairly well. What helps most: ${formatFactorPhrase(
      strongest,
    )}. What holds it back most: ${formatFactorPhrase(
      biggestConstraint,
    )}, so look at that first.`;
  }

  return `This place scores low. What holds it back most: ${formatFactorPhrase(
    biggestConstraint,
  )}. What helps most: ${formatFactorPhrase(strongest)}.`;
}

function buildTrustNotes(geodata: GeodataResult | null, ranked: RankedFactorInsight[], saved: boolean) {
  if (!geodata) {
    return [];
  }

  const sources = Object.values(geodata.sources);
  const liveCount = sources.filter((source) => source.status === "live").length;
  const derivedCount = sources.filter((source) => source.status === "derived").length;
  const limitedCount = sources.filter((source) => source.status === "limited").length;
  const unavailableCount = sources.filter((source) => source.status === "unavailable").length;

  const proxyWeight = ranked
    .filter((factor) => factor.evidenceKind === "proxy")
    .reduce((total, factor) => total + factor.weight, 0);

  const when = saved ? " when this was saved" : "";
  const notes = [
    derivedCount > 0
      ? `${liveCount} live sources answered${when}, and ${derivedCount} readings were worked out from them.`
      : `${liveCount} live sources answered${when}.`,
  ];

  if (limitedCount > 0 || unavailableCount > 0) {
    notes.push(
      `${limitedCount + unavailableCount} sources gave little or nothing here. Those gaps are shown, not guessed.`,
    );
  }

  if (proxyWeight >= 0.3) {
    notes.push(describeStandIn(proxyWeight));
  }

  return notes;
}

export function buildAnalysisOverview(args: {
  geodata: GeodataResult | null;
  score: SiteScore | null;
  profile: MissionProfile;
  locationName: string;
  loading: boolean;
  error: string | null;
  /** The brief is a copy saved on this device, not a fresh answer. */
  saved?: boolean;
}): AnalysisOverview {
  const { geodata, score, locationName, loading, error, saved = false } = args;

  if (!geodata && loading) {
    return {
      tone: "loading",
      confidenceLabel: "Getting the first readings",
      summary: `Getting terrain, roads, water, weather and hazards for ${locationName}.`,
      statusDetail:
        "You can keep using the map. Cards fill in as the sources answer.",
      strengths: [],
      watchouts: [],
      dataGaps: [],
      trustNotes: [
        "Still waiting for the sources to answer.",
        "Anything that can't be checked will say so.",
      ],
      nextSteps: ["Wait for the first analysis to complete.", "Open a different place if this region stalls."],
      proxyWeight: 0,
    };
  }

  if (!geodata) {
    return {
      tone: error ? "error" : "unavailable",
      confidenceLabel: "Nothing loaded yet",
      summary: error
        ? `Couldn't get the readings for ${locationName} just now.`
        : "Search for a place or click the map to start.",
      statusDetail:
        error ??
        "Pick a place first, and its score and readings show here.",
      strengths: [],
      watchouts: [],
      dataGaps: [],
      trustNotes: [
        "GeoSight never makes up readings when a source doesn't answer.",
      ],
      nextSteps: [
        "Search a city, address, landmark, or coordinates.",
        "Start from a featured example if you want a guided first run.",
      ],
      proxyWeight: 0,
    };
  }

  const ranked = rankFactorInsights(score);
  const sources = Object.values(geodata.sources);
  const limitedCount = sources.filter((source) => source.status === "limited").length;
  const unavailableCount = sources.filter((source) => source.status === "unavailable").length;
  const proxyWeight = ranked
    .filter((factor) => factor.evidenceKind === "proxy")
    .reduce((total, factor) => total + factor.weight, 0);

  const tone = saved || error?.toLowerCase().includes("cached")
    ? "cached"
    : unavailableCount > 0 || limitedCount > 1
      ? "partial"
      : proxyWeight >= 0.3
        ? "estimated"
        : "ready";

  const UNAVAILABLE_PATTERN = /unavailable|not available|no data|limited/i;

  const allStrengths = [...ranked]
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3)
    .map((factor) => `${factor.label}: ${factor.shortDetail}${evidenceTag(factor.evidenceKind)}`);
  const allWatchouts = [...ranked]
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 3)
    .map((factor) => `${factor.label}: ${factor.shortDetail}${evidenceTag(factor.evidenceKind)}`);

  const strengths = allStrengths.filter((s) => !UNAVAILABLE_PATTERN.test(s));
  const watchouts = allWatchouts.filter((s) => !UNAVAILABLE_PATTERN.test(s));
  const dataGaps = [
    ...allStrengths.filter((s) => UNAVAILABLE_PATTERN.test(s)),
    ...allWatchouts.filter((s) => UNAVAILABLE_PATTERN.test(s)),
    ...(score?.factors ?? [])
      .filter((factor) => factor.score === null)
      .map((factor) => `${factor.label}: no data came back, so it's left out of the score.`),
  ];

  return {
    tone,
    confidenceLabel:
      tone === "ready"
        ? "Most sources answered"
        : tone === "cached"
          ? "Saved readings, couldn't refresh"
          : tone === "estimated"
            ? "Most sources answered, some of the score is estimated"
            : "Some readings are missing",
    summary: score
      ? buildSummaryFromScore(score, ranked)
      : `The readings for ${locationName} are in, but too little came back to give it a score.`,
    statusDetail:
      tone === "cached"
        ? "New readings couldn't be loaded, so these are the last ones that were."
        : tone === "partial"
          ? `${limitedCount + unavailableCount} sources gave little or nothing here, so this only covers what could be checked.`
          : tone === "estimated"
            ? "Most sources answered, but a good part of the score is estimated."
            : "This comes from the live readings and what was worked out from them.",
    strengths,
    watchouts,
    dataGaps,
    trustNotes: buildTrustNotes(geodata, ranked, saved),
    nextSteps: [
      "Open Why this score to see what helped and what hurt.",
      "Open Where this comes from to see how fresh the readings are.",
      "Save this place to compare it with another.",
    ],
    proxyWeight,
  };
}
