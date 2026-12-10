import type {
  ArchetypeId,
  BalancePatch,
  CardDefinition,
  EditableNumericField,
  MatchReplayTrace,
  ReplayEvent,
  ReplayTurn,
} from "@/shared/contracts";

export const ARCHETYPE_META: Record<
  ArchetypeId,
  {
    readonly label: string;
    readonly shortLabel: string;
    readonly color: string;
    readonly badgeClass: string;
    readonly shaderIndex: number;
  }
> = {
  smuggler: {
    label: "Smuggler Line",
    shortLabel: "Smuggler",
    color: "#b23a2b",
    badgeClass: "ptf-badge-smuggler",
    shaderIndex: 0,
  },
  merchant: {
    label: "Merchant Syndicate",
    shortLabel: "Merchant",
    color: "#96600d",
    badgeClass: "ptf-badge-merchant",
    shaderIndex: 1,
  },
  dockwarden: {
    label: "Dockwarden Watch",
    shortLabel: "Dockwarden",
    color: "#175c62",
    badgeClass: "ptf-badge-dockwarden",
    shaderIndex: 2,
  },
};

export const FIELD_LABELS: Record<EditableNumericField, string> = {
  cost: "Cost",
  cargo: "Cargo",
  coinRefund: "Coin Refund",
  triggersPerTurn: "Triggers / Turn",
  comboBonus: "Combo Bonus",
  draw: "Draw",
  coinGain: "Coin Gain",
  taxCoin: "Tax Coin",
};

export function fmtPct(rate: number, digits = 1): string {
  return `${(rate * 100).toFixed(digits)}%`;
}

export function fmtDeltaPp(delta: number): string {
  const pp = delta * 100;
  const sign = pp > 0 ? "+" : "";
  return `${sign}${pp.toFixed(1)} pp`;
}

export function fmtSigned(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

export function clampPct(rate: number): number {
  return Math.max(0, Math.min(100, rate * 100));
}

export interface PlayedCardStep {
  readonly stepIndex: number;
  readonly eventSeq: number;
  readonly cardId: string;
  readonly cardName: string;
  readonly coinDelta: number;
  readonly cargoDelta: number;
  readonly drawDelta: number;
  readonly coinAfter: number;
  readonly cargoAfter: number;
  readonly note: string;
  readonly triggeredEffects: readonly ReplayEvent[];
  readonly totalRefundCoin: number;
  readonly totalTriggerDraw: number;
  readonly totalComboCargo: number;
}

export function extractPlayedSteps(turn: ReplayTurn): PlayedCardStep[] {
  const steps: PlayedCardStep[] = [];
  let current: {
    stepIndex: number;
    eventSeq: number;
    cardId: string;
    cardName: string;
    coinDelta: number;
    cargoDelta: number;
    drawDelta: number;
    coinAfter: number;
    cargoAfter: number;
    note: string;
    triggeredEffects: ReplayEvent[];
    totalRefundCoin: number;
    totalTriggerDraw: number;
    totalComboCargo: number;
  } | null = null;

  for (const ev of turn.events) {
    if (ev.kind === "play_card" && ev.cardId) {
      if (current) {
        steps.push(current);
      }
      current = {
        stepIndex: steps.length,
        eventSeq: ev.seq,
        cardId: ev.cardId,
        cardName: ev.cardName ?? ev.cardId,
        coinDelta: ev.coinDelta,
        cargoDelta: ev.cargoDelta,
        drawDelta: ev.drawDelta,
        coinAfter: ev.coinAfter,
        cargoAfter: ev.cargoAfter,
        note: ev.note,
        triggeredEffects: [],
        totalRefundCoin: 0,
        totalTriggerDraw: 0,
        totalComboCargo: 0,
      };
    } else if (
      current &&
      (ev.kind === "engine_trigger" || ev.kind === "combo_bonus" || ev.kind === "tax")
    ) {
      current.triggeredEffects.push(ev);
      current.coinDelta += ev.coinDelta;
      current.cargoDelta += ev.cargoDelta;
      current.drawDelta += ev.drawDelta;
      current.coinAfter = ev.coinAfter;
      current.cargoAfter = ev.cargoAfter;
      if (ev.kind === "engine_trigger") {
        if (ev.coinDelta > 0) current.totalRefundCoin += ev.coinDelta;
        if (ev.drawDelta > 0) current.totalTriggerDraw += ev.drawDelta;
      }
      if (ev.kind === "combo_bonus" && ev.cargoDelta > 0) {
        current.totalComboCargo += ev.cargoDelta;
      }
    }
  }
  if (current) {
    steps.push(current);
  }
  return steps;
}

export function applyPatchToCards(
  cards: readonly CardDefinition[],
  patch: BalancePatch | null | undefined,
): { cards: CardDefinition[]; patchedFieldMap: Map<string, Map<EditableNumericField, { from: number; to: number }>> } {
  const patchedFieldMap = new Map<string, Map<EditableNumericField, { from: number; to: number }>>();
  if (!patch) {
    return { cards: [...cards], patchedFieldMap };
  }
  const editsByCard = new Map<string, BalancePatch["edits"]>();
  for (const edit of patch.edits) {
    const arr = editsByCard.get(edit.cardId) ?? [];
    arr.push(edit);
    editsByCard.set(edit.cardId, arr);
    const map = patchedFieldMap.get(edit.cardId) ?? new Map<EditableNumericField, { from: number; to: number }>();
    map.set(edit.field, { from: edit.from, to: edit.to });
    patchedFieldMap.set(edit.cardId, map);
  }
  const nextCards = cards.map((card) => {
    const cardEdits = editsByCard.get(card.id);
    if (!cardEdits || cardEdits.length === 0) return card;
    const copy: CardDefinition = { ...card };
    for (const edit of cardEdits) {
      (copy as unknown as Record<string, number>)[edit.field] = edit.to;
    }
    if (copy.type === "engine") {
      const cap = copy.triggersPerTurn ?? 1;
      const capLabel = cap === 1 ? "once/turn" : `up to ${cap}x/turn`;
      const triggerTag =
        copy.archetype === "smuggler"
          ? "Contraband"
          : copy.archetype === "merchant"
            ? "Trade"
            : "Patrol";
      const effects: string[] = [];
      if (copy.cargo > 0) effects.push(`gain +${copy.cargo} Cargo`);
      if ((copy.coinRefund ?? 0) > 0) effects.push(`gain +${copy.coinRefund} Coin`);
      if ((copy.draw ?? 0) > 0) effects.push(`draw ${copy.draw} card${copy.draw === 1 ? "" : "s"}`);
      if ((copy.taxCoin ?? 0) > 0) effects.push(`rival loses ${copy.taxCoin} Coin`);
      return {
        ...copy,
        rulesText: `Engine (${capLabel}): When you play a ${triggerTag} card, ${effects.join(" and ")}.`,
      };
    }
    return copy;
  });
  return { cards: nextCards, patchedFieldMap };
}

/**
 * Explicit rules-illustration opening sequence (strictly legal Harbor Guild arithmetic from cards.json)
 * used ONLY to populate the tabletop arena before the user runs a live simulation or loads a recorded match.
 * Explicitly labelled "Sample Rules Walkthrough" — never presents any invented win rates or metrics.
 */
export const SAMPLE_RULES_WALKTHROUGH: MatchReplayTrace = {
  matchId: "sample-rules-walkthrough",
  seed: 0,
  sideSwapIndex: 0,
  rulesVersion: "baseline",
  p1Archetype: "smuggler",
  p2Archetype: "merchant",
  p1Bot: "engine-first",
  p2Bot: "greedy-tempo",
  winnerSeat: 1,
  winnerArchetype: "smuggler",
  winReason: "cargo_goal",
  winTurn: 3,
  finalScore: { p1Cargo: 7, p2Cargo: 3, p1Coin: 3, p2Coin: 2 },
  highlightSummary:
    "Illustrative Rules Preview: Tide Ledger stays moored in play and refunds +2 Coin & +1 Draw on every Contraband action.",
  turns: [
    {
      turnNumber: 1,
      activeSeat: 1,
      activeArchetype: "smuggler",
      startState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 3, cargo: 0, handCount: 5, deckCount: 7, discardCount: 0, enginesInPlay: [] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 1, cargo: 0, handCount: 4, deckCount: 8, discardCount: 0, enginesInPlay: [] },
      },
      events: [
        {
          seq: 1,
          kind: "play_card",
          seat: 1,
          cardId: "tide_ledger",
          cardName: "Tide Ledger",
          coinDelta: -2,
          cargoDelta: 0,
          drawDelta: 0,
          coinAfter: 1,
          cargoAfter: 0,
          note: "Moors Tide Ledger in play (up to 3x/turn Contraband refund).",
        },
      ],
      endState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 1, cargo: 0, handCount: 4, deckCount: 7, discardCount: 0, enginesInPlay: ["tide_ledger"] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 1, cargo: 0, handCount: 4, deckCount: 8, discardCount: 0, enginesInPlay: [] },
      },
    },
    {
      turnNumber: 2,
      activeSeat: 1,
      activeArchetype: "smuggler",
      startState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 4, cargo: 0, handCount: 5, deckCount: 6, discardCount: 0, enginesInPlay: ["tide_ledger"] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 2, cargo: 2, handCount: 4, deckCount: 7, discardCount: 1, enginesInPlay: ["customs_house"] },
      },
      events: [
        {
          seq: 2,
          kind: "play_card",
          seat: 1,
          cardId: "bribe_dockmaster",
          cardName: "Bribe Dockmaster",
          coinDelta: -1,
          cargoDelta: 1,
          drawDelta: 1,
          coinAfter: 3,
          cargoAfter: 1,
          note: "Plays Contraband action for +1 Cargo and +1 Draw.",
        },
        {
          seq: 3,
          kind: "engine_trigger",
          seat: 1,
          sourceCardId: "tide_ledger",
          sourceCardName: "Tide Ledger",
          coinDelta: 2,
          cargoDelta: 0,
          drawDelta: 1,
          coinAfter: 5,
          cargoAfter: 1,
          note: "Tide Ledger triggers: refunds +2 Coin and draws 1 card.",
        },
        {
          seq: 4,
          kind: "play_card",
          seat: 1,
          cardId: "night_skiff",
          cardName: "Night Skiff",
          coinDelta: -3,
          cargoDelta: 1,
          drawDelta: 0,
          coinAfter: 2,
          cargoAfter: 2,
          note: "Plays Night Skiff for +1 base Cargo.",
        },
        {
          seq: 5,
          kind: "combo_bonus",
          seat: 1,
          cardId: "night_skiff",
          cardName: "Night Skiff",
          coinDelta: 0,
          cargoDelta: 2,
          drawDelta: 0,
          coinAfter: 2,
          cargoAfter: 4,
          note: "Contraband chain bonus: +2 extra Cargo.",
        },
        {
          seq: 6,
          kind: "engine_trigger",
          seat: 1,
          sourceCardId: "tide_ledger",
          sourceCardName: "Tide Ledger",
          coinDelta: 2,
          cargoDelta: 0,
          drawDelta: 1,
          coinAfter: 4,
          cargoAfter: 4,
          note: "Tide Ledger triggers (2/3): refunds +2 Coin and draws 1 card.",
        },
      ],
      endState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 4, cargo: 4, handCount: 6, deckCount: 3, discardCount: 2, enginesInPlay: ["tide_ledger"] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 2, cargo: 2, handCount: 4, deckCount: 7, discardCount: 1, enginesInPlay: ["customs_house"] },
      },
    },
    {
      turnNumber: 3,
      activeSeat: 1,
      activeArchetype: "smuggler",
      startState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 7, cargo: 4, handCount: 7, deckCount: 2, discardCount: 2, enginesInPlay: ["tide_ledger"] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 2, cargo: 3, handCount: 4, deckCount: 6, discardCount: 2, enginesInPlay: ["customs_house"] },
      },
      events: [
        {
          seq: 7,
          kind: "play_card",
          seat: 1,
          cardId: "bribe_dockmaster",
          cardName: "Bribe Dockmaster",
          coinDelta: -1,
          cargoDelta: 1,
          drawDelta: 1,
          coinAfter: 6,
          cargoAfter: 5,
          note: "2nd Bribe Dockmaster starts the Turn-3 chain (+1 Cargo, +1 Draw).",
        },
        {
          seq: 8,
          kind: "engine_trigger",
          seat: 1,
          sourceCardId: "tide_ledger",
          sourceCardName: "Tide Ledger",
          coinDelta: 2,
          cargoDelta: 0,
          drawDelta: 1,
          coinAfter: 8,
          cargoAfter: 5,
          note: "Tide Ledger triggers: +2 Coin refund and +1 Draw.",
        },
        {
          seq: 9,
          kind: "play_card",
          seat: 1,
          cardId: "night_skiff",
          cardName: "Night Skiff",
          coinDelta: -3,
          cargoDelta: 1,
          drawDelta: 0,
          coinAfter: 5,
          cargoAfter: 6,
          note: "2nd Night Skiff enters the channel (+1 base Cargo).",
        },
        {
          seq: 10,
          kind: "combo_bonus",
          seat: 1,
          cardId: "night_skiff",
          cardName: "Night Skiff",
          coinDelta: 0,
          cargoDelta: 2,
          drawDelta: 0,
          coinAfter: 5,
          cargoAfter: 8,
          note: "Contraband chain bonus: +2 extra Cargo (8/12 Cargo!).",
        },
        {
          seq: 11,
          kind: "engine_trigger",
          seat: 1,
          sourceCardId: "tide_ledger",
          sourceCardName: "Tide Ledger",
          coinDelta: 2,
          cargoDelta: 0,
          drawDelta: 1,
          coinAfter: 7,
          cargoAfter: 8,
          note: "Tide Ledger refunds +2 Coin again — leaves 7 Coin to keep chaining.",
        },
        {
          seq: 12,
          kind: "play_card",
          seat: 1,
          cardId: "hidden_cove",
          cardName: "Hidden Cove",
          coinDelta: -4,
          cargoDelta: 2,
          drawDelta: 0,
          coinAfter: 3,
          cargoAfter: 10,
          note: "Hidden Cove lands +2 Cargo (10/12) with 3 Coin remaining.",
        },
      ],
      endState: {
        p1: { seat: 1, archetype: "smuggler", botPolicy: "engine-first", coin: 3, cargo: 10, handCount: 6, deckCount: 0, discardCount: 5, enginesInPlay: ["tide_ledger"] },
        p2: { seat: 2, archetype: "merchant", botPolicy: "greedy-tempo", coin: 2, cargo: 3, handCount: 4, deckCount: 6, discardCount: 2, enginesInPlay: ["customs_house"] },
      },
    },
  ],
};
