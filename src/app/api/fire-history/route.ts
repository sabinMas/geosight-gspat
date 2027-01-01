import { NextRequest, NextResponse } from "next/server";
import {
  applyRateLimit,
  clampNumber,
  createRateLimitResponse,
  getCoordinatesFromSearchParams,
  parseCoordinate,
  rateLimitHeaders,
} from "@/lib/request-guards";
import { fetchFireHistory } from "@/lib/fire-history";

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "fire-history", {
    windowMs: 60_000,
    maxRequests: 12,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const coordinates = getCoordinatesFromSearchParams(request.nextUrl.searchParams);
  if (!coordinates) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  // parseCoordinate reads a missing value as 0, so only parse `years` when it was sent.
  const yearsParam = request.nextUrl.searchParams.get("years");
  const years = Math.round(
    clampNumber(yearsParam ? parseCoordinate(yearsParam) : null, 1, 25, 10),
  );

  try {
    const summary = await fetchFireHistory(coordinates, years);
    if (summary.status === "unavailable") {
      // Say so instead of showing an all-zero chart as "no fire activity".
      return NextResponse.json(
        { error: "Fire history unavailable.", unavailableYears: summary.unavailableYears },
        { status: 502, headers: { ...rateLimitHeaders(rateLimit), "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(summary, {
      headers: {
        // Only a complete answer is kept for a day; a partial one gets a short cache.
        "Cache-Control":
          summary.status === "ok" || summary.status === "not_covered"
            ? "s-maxage=86400, stale-while-revalidate=86400"
            : "s-maxage=1800",
        ...rateLimitHeaders(rateLimit),
      },
    });
  } catch {
    return NextResponse.json({ error: "Fire history unavailable." }, { status: 502 });
  }
}
