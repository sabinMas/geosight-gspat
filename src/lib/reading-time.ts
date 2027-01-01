/** "1:00 PM", with the day when it isn't today, on the reader's clock. */
export function formatReadingTime(iso: string | null | undefined, now: Date = new Date()): string | null {
  const at = new Date(iso ?? "");
  if (!iso || Number.isNaN(at.getTime())) return null;
  const clock = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === now.toDateString()
    ? clock
    : `${clock} on ${at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`;
}
