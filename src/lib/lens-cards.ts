import type { WorkspaceCardDefinition, WorkspaceCardId } from "@/types";

/**
 * Cards shown while a lens is on: the lens's own, plus any the visitor added
 * or opened themselves.
 */
export function cardsForLens(
  cards: WorkspaceCardDefinition[],
  lensCardIds: readonly WorkspaceCardId[] | null,
  addedCardIds: readonly WorkspaceCardId[],
): WorkspaceCardDefinition[] {
  if (!lensCardIds) return cards;
  return cards.filter((card) => lensCardIds.includes(card.id) || addedCardIds.includes(card.id));
}

/**
 * What is really on screen. A card that is switched on but left out by the lens
 * reads as off, so its button says "Add" and pressing it works.
 */
export function shownCards(
  visibility: Record<WorkspaceCardId, boolean>,
  workspaceCards: WorkspaceCardDefinition[],
  shown: WorkspaceCardDefinition[],
): Record<WorkspaceCardId, boolean> {
  const shownIds = new Set(shown.map((card) => card.id));
  const next = { ...visibility };
  for (const card of workspaceCards) {
    if (!shownIds.has(card.id)) next[card.id] = false;
  }
  return next;
}

/** The added list after a card is switched on or off. */
export function withAddedCard(
  added: readonly WorkspaceCardId[],
  cardId: WorkspaceCardId,
  visible: boolean,
): WorkspaceCardId[] {
  const rest = added.filter((id) => id !== cardId);
  return visible ? [...rest, cardId] : rest;
}
