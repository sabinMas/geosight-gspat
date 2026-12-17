export type BriefTab = "discover" | "trail" | "hunt";

export const BRIEF_TABS: Array<{ id: BriefTab; label: string }> = [
  { id: "discover", label: "Discover" },
  { id: "trail", label: "Trail" },
  { id: "hunt", label: "Hunt" },
];

/** Which tab the phone brief opens on for the lens the user picked. */
export function defaultBriefTab(lensId: string | null | undefined): BriefTab {
  if (lensId === "hunt-planner" || lensId === "land-quick-check") return "hunt";
  if (lensId === "trail-scout" || lensId === "road-trip") return "trail";
  return "discover";
}
