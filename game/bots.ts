import type { ArchetypeId, BotPolicyId, CardDefinition } from "../shared/contracts.ts";

export interface BotContext {
  readonly policy: BotPolicyId;
  readonly turnNumber: number;
  readonly winCargo: number;
  readonly turnCap: number;
  readonly actorArchetype: ArchetypeId;
  readonly actorCoin: number;
  readonly actorCargo: number;
  readonly opponentCoin: number;
  readonly opponentCargo: number;
  readonly hand: readonly CardDefinition[];
  readonly enginesInPlay: readonly CardDefinition[];
  readonly contrabandPlayedThisTurn: number;
  readonly engineTriggersUsed: Record<string, number>;
}

export function engineMatchesAction(engine: CardDefinition, action: CardDefinition): boolean {
  if (engine.archetype === "smuggler") return action.tags.includes("contraband");
  if (engine.archetype === "merchant") return action.tags.includes("trade");
  return action.tags.includes("patrol");
}

export function isComboMet(card: CardDefinition, ctx: {
  contrabandPlayedThisTurn: number;
  enginesInPlayCount: number;
  actorCargo: number;
  opponentCargo: number;
}): boolean {
  if ((card.comboBonus ?? 0) <= 0) return false;
  if (card.archetype === "smuggler") return ctx.contrabandPlayedThisTurn > 0;
  if (card.archetype === "merchant") return ctx.enginesInPlayCount > 0;
  return ctx.actorCargo < ctx.opponentCargo;
}

function scorePlay(card: CardDefinition, ctx: BotContext): number {
  if (card.cost > ctx.actorCoin) return Number.NEGATIVE_INFINITY;
  if (card.type === "engine" && ctx.enginesInPlay.some((e) => e.id === card.id)) {
    return Number.NEGATIVE_INFINITY;
  }

  let cargoGain = card.type === "action" ? card.cargo : 0;
  let coinDelta = (card.coinGain ?? 0) - card.cost;
  let drawGain = card.type === "action" ? (card.draw ?? 0) : 0;
  let taxGain = card.type === "action" ? (card.taxCoin ?? 0) : 0;

  if (card.type === "action") {
    if (
      isComboMet(card, {
        contrabandPlayedThisTurn: ctx.contrabandPlayedThisTurn,
        enginesInPlayCount: ctx.enginesInPlay.length,
        actorCargo: ctx.actorCargo,
        opponentCargo: ctx.opponentCargo,
      })
    ) {
      cargoGain += card.comboBonus ?? 0;
    }

    for (const engine of ctx.enginesInPlay) {
      const used = ctx.engineTriggersUsed[engine.id] ?? 0;
      const cap = engine.triggersPerTurn ?? 1;
      if (used < cap && engineMatchesAction(engine, card)) {
        cargoGain += engine.cargo ?? 0;
        coinDelta += engine.coinRefund ?? 0;
        drawGain += engine.draw ?? 0;
        taxGain += engine.taxCoin ?? 0;
      }
    }
  }

  // Always take immediate lethal first.
  if (ctx.actorCargo + cargoGain >= ctx.winCargo) {
    return 1000 + cargoGain * 10 - card.cost;
  }

  if (card.type === "engine") {
    const turnsLeft = Math.max(0, ctx.turnCap - ctx.turnNumber);
    const perTriggerValue =
      (card.cargo ?? 0) * 2.1 +
      (card.coinRefund ?? 0) * 1.4 +
      (card.draw ?? 0) * 1.5 +
      (card.taxCoin ?? 0) * 1.0;
    const engineValue = turnsLeft * perTriggerValue * Math.min(card.triggersPerTurn ?? 1, 3);
    if (ctx.policy === "engine-first") {
      return turnsLeft >= 3 ? 55 + engineValue - card.cost : engineValue - card.cost * 3;
    }
    // greedy-tempo still plays engines early when affordable, weighted lower than immediate high cargo.
    return turnsLeft >= 4 ? 18 + engineValue * 0.45 - card.cost : -5;
  }

  const hasAffordableContrabandEnabler =
    card.archetype === "smuggler" &&
    (card.comboBonus ?? 0) > 0 &&
    ctx.contrabandPlayedThisTurn === 0 &&
    ctx.hand.some(
      (other) =>
        other !== card &&
        other.type === "action" &&
        other.tags.includes("contraband") &&
        (other.comboBonus ?? 0) === 0 &&
        other.cost <= ctx.actorCoin
    );

  if (ctx.policy === "engine-first") {
    const isEnabler =
      card.tags.includes("contraband") &&
      (card.comboBonus ?? 0) === 0 &&
      ((card.draw ?? 0) > 0 || (card.coinGain ?? 0) > 0);
    return (
      cargoGain * 4.4 +
      coinDelta * 2.2 +
      drawGain * 3.6 +
      taxGain * 1.8 +
      (isEnabler && ctx.contrabandPlayedThisTurn === 0 ? 7 : 0) -
      (hasAffordableContrabandEnabler ? 14 : 0)
    );
  }

  // greedy-tempo
  return (
    cargoGain * 5.2 +
    coinDelta * 1.6 +
    drawGain * 2.6 +
    taxGain * 1.5 -
    (hasAffordableContrabandEnabler ? 9 : 0)
  );
}

export function chooseCardIndex(ctx: BotContext): number {
  let bestIdx = -1;
  let bestScore = -0.001;
  for (let i = 0; i < ctx.hand.length; i += 1) {
    const card = ctx.hand[i]!;
    const score = scorePlay(card, ctx);
    if (score > bestScore || (score === bestScore && bestIdx !== -1 && card.id < ctx.hand[bestIdx]!.id)) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}
