import type {
  ArchetypeId,
  BalancePatch,
  CardDefinition,
  EditableNumericField,
  ReplayEvent,
  ReplayTurn,
} from "./contracts";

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
  draw: "Bonus Draw",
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

export function fmtTimecode(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

export function formatPatchSummary(
  patch: BalancePatch,
  cards: readonly CardDefinition[],
): string {
  const cardById = new Map(cards.map((c) => [c.id, c.name]));
  return patch.edits
    .map((e) => `${cardById.get(e.cardId) ?? e.cardId}: ${FIELD_LABELS[e.field]} ${e.from} → ${e.to}`)
    .join(" · ");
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
): {
  cards: CardDefinition[];
  patchedFieldMap: Map<string, Map<EditableNumericField, { from: number; to: number }>>;
} {
  const patchedFieldMap = new Map<
    string,
    Map<EditableNumericField, { from: number; to: number }>
  >();
  if (!patch) {
    return { cards: [...cards], patchedFieldMap };
  }
  const editsByCard = new Map<string, BalancePatch["edits"]>();
  for (const edit of patch.edits) {
    const arr = editsByCard.get(edit.cardId) ?? [];
    arr.push(edit);
    editsByCard.set(edit.cardId, arr);
    const map =
      patchedFieldMap.get(edit.cardId) ??
      new Map<EditableNumericField, { from: number; to: number }>();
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
