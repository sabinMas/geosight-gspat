import { ExternalRequestTimeoutError } from "@/lib/network";

/** The place search answered, and nothing matched what was typed. */
export class PlaceNotFoundError extends Error {
  constructor() {
    super("No matching place found.");
    this.name = "PlaceNotFoundError";
  }
}

export const NO_MATCHES_MESSAGE = "No matches. Try a nearby town, or lat, long.";
export const MATCHES_FAILED_MESSAGE = "Couldn't check for matches just now. Try again in a moment, or type lat, long.";

/** What to tell someone when the place they typed didn't open. */
export function describeLookupFailure(query: string, error: unknown, online = true): string {
  const place = query.trim();
  if (error instanceof PlaceNotFoundError) {
    return `Couldn't find ${place}. Check the spelling, or type lat, long.`;
  }
  if (!online) {
    return `No signal to look up ${place}. Try again when you have some, or type lat, long.`;
  }
  if (error instanceof ExternalRequestTimeoutError) {
    return `Looking up ${place} took too long. Try again in a moment, or type lat, long.`;
  }
  return `Couldn't look up ${place} just now. Try again in a moment, or type lat, long.`;
}
