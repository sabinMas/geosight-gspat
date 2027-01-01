import { NextRequest, NextResponse } from "next/server";
import type { FreshAlerts } from "@/lib/fresh-alerts";
import { fetchNwsAlerts } from "@/lib/noaa-nws";
import {
  applyRateLimit,
  createRateLimitResponse,
  getCoordinatesFromSearchParams,
  rateLimitHeaders,
} from "@/lib/request-guards";
import { isInUsTerritory } from "@/lib/us-territory";

/**
 * National Weather Service alerts on their own, because /api/geodata may be an
 * hour old and a tornado warning often lasts less than that.
 */
const CACHE_SECONDS = 120;

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "weather-alerts", {
    windowMs: 60_000,
    maxRequests: 30,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const coordinates = getCoordinatesFromSearchParams(request.nextUrl.searchParams);
  if (!coordinates) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }
  if (!isInUsTerritory(coordinates.lat, coordinates.lng)) {
    return NextResponse.json({ error: "Weather alerts only cover the US." }, { status: 404 });
  }

  const checkedAt = new Date().toISOString();
  try {
    const summary = await fetchNwsAlerts(coordinates.lat, coordinates.lng);
    const body: FreshAlerts = { checkedAt, summary };
    return NextResponse.json(body, {
      // No stale-while-revalidate: an old answer here is the problem this route fixes.
      headers: { "Cache-Control": `public, s-maxage=${CACHE_SECONDS}`, ...rateLimitHeaders(rateLimit) },
    });
  } catch (error) {
    console.warn("[weather-alerts] check failed:", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: "Couldn't check National Weather Service alerts." },
      { status: 502, headers: { "Cache-Control": "no-store", ...rateLimitHeaders(rateLimit) } },
    );
  }
}
