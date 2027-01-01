import { EXPLORER_LENSES } from "@/lib/explorer-lenses";
import { getVisibleCardsForMode } from "@/lib/app-mode";
import { cardsForLens, shownCards, withAddedCard } from "@/lib/lens-cards";
import { getSuggestedCardIdForIntent, detectWorkspaceIntent } from "@/lib/workspace-intent";
import {
  getWorkspaceCardDefaults,
  getWorkspaceCardsForProfile,
  mergeWorkspacePreferences,
} from "@/lib/workspace-cards";
import type { WorkspaceCardId } from "@/types";

/** What the workspace does with a lens on, after the visitor added some cards. */
function shownWith(lensId: string, added: WorkspaceCardId[]) {
  const lens = EXPLORER_LENSES.find((candidate) => candidate.id === lensId)!;
  const available = getVisibleCardsForMode("explorer", getWorkspaceCardsForProfile(lens.profileId)).filter(
    (card) => card.zone === "workspace",
  );
  const switchedOn = mergeWorkspacePreferences(
    lens.profileId,
    "explorer",
    Object.fromEntries(added.map((id) => [id, true])),
  );
  const shown = cardsForLens(
    available.filter((card) => switchedOn[card.id]),
    lens.defaultCards,
    added,
  );
  return { ids: shown.map((card) => card.id), visibility: shownCards(switchedOn, available, shown) };
}

describe("cards a visitor opens", () => {
  const outsideEveryLens: WorkspaceCardId[] = [
    "fire-history",
    "climate-history",
    "earthquake-history",
    "compare",
    "source-awareness",
  ];

  for (const lens of EXPLORER_LENSES) {
    it(`appear with ${lens.label} on`, () => {
      const { ids, visibility } = shownWith(lens.id, [...outsideEveryLens, "factor-breakdown"]);
      for (const id of [...outsideEveryLens, "factor-breakdown"] as WorkspaceCardId[]) {
        expect(ids).toContain(id);
        expect(visibility[id]).toBe(true);
      }
    });

    it(`stay out of ${lens.label} until then`, () => {
      const { ids, visibility } = shownWith(lens.id, []);
      for (const id of outsideEveryLens) {
        expect(ids).not.toContain(id);
        expect(visibility[id]).toBe(false);
      }
    });
  }

  it("read as off when the lens leaves them out, so the button says Add", () => {
    const cards = getWorkspaceCardsForProfile("hiking").filter((card) => card.zone === "workspace");
    const on = { ...getWorkspaceCardDefaults("hiking", "explorer"), "fire-history": true };
    const shown = cardsForLens(cards.filter((card) => on[card.id]), ["outdoor-fit"], []);
    expect(shownCards(on, cards, shown)["fire-history"]).toBe(false);
  });

  it("are forgotten when switched off again", () => {
    expect(withAddedCard(["compare", "fire-history"], "compare", false)).toEqual(["fire-history"]);
    expect(withAddedCard(["compare"], "compare", true)).toEqual(["compare"]);
  });
});

describe("a plain question", () => {
  it("doesn't ask for a card that explorers can't see", () => {
    const wanted = getSuggestedCardIdForIntent(detectWorkspaceIntent("Is it a good spot to camp?"));
    expect(wanted).toBe("score");
    expect(
      getVisibleCardsForMode("explorer", getWorkspaceCardsForProfile("hiking")).map((card) => card.id),
    ).not.toContain("score");
  });
});
