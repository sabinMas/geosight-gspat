import { NextRequest, NextResponse } from "next/server";
import {
  applyRateLimit,
  clampNumber,
  createRateLimitResponse,
  getCoordinatesFromSearchParams,
  parseCoordinate,
  rateLimitHeaders,
} from "@/lib/request-guards";
import { fetchElevationProfile } from "@/lib/usgs";

export async function GET(request: NextRequest) {
  const rateLimit = await applyRateLimit(request, "elevation", {
    windowMs: 60_000,
    maxRequests: 24,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit);
  }

  const coordinates = getCoordinatesFromSearchParams(request.nextUrl.searchParams);
  const lengthKm = parseCoordinate(request.nextUrl.searchParams.get("lengthKm"));
  const samples = parseCoordinate(request.nextUrl.searchParams.get("samples"));

  if (!coordinates) {
    return NextResponse.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  try {
    // An odd count puts a sample right on the spot, so its elevation needs no lookup of its own.
    const sampleCount = Math.floor(clampNumber(samples, 5, 15, 9) / 2) * 2 + 1;
    const profileData = await fetchElevationProfile(
      coordinates,
      {
        lengthKm: clampNumber(lengthKm, 4, 24, 12),
        samples: sampleCount,
      },
    );
    const elevation = profileData.profile[(sampleCount - 1) / 2]?.elevation ?? null;
    // Only cache a profile that has data. An all-empty answer usually means the
    // elevation services were down, and caching it would hide them for 6 hours.
    const hasData = profileData.profile.some((point) => point.elevation !== null);
    return NextResponse.json(
      { elevation, ...profileData },
      {
        headers: {
          "Cache-Control": hasData
            ? "s-maxage=21600, stale-while-revalidate=43200"
            : "no-store",
          ...rateLimitHeaders(rateLimit),
        },
      },
    );
  } catch {
    return NextResponse.json({
      elevation: null,
      profile: [],
      summary: {
        lengthKm: 0,
        minElevation: null,
        maxElevation: null,
        elevationGain: null,
        elevationLoss: null,
      },
      sources: [],
      note: "Elevation service unavailable.",
    }, { headers: { "Cache-Control": "no-store" } });
  }
}
