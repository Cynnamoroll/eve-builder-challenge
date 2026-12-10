import baseCatalogJson from "./cards.json" with { type: "json" };
import { chooseCardIndex, engineMatchesAction, isComboMet } from "./bots.ts";
import { createRng, hashSeed } from "./rng.ts";
import type {
  ArchetypeId,
  BalancePatch,
  BotPolicyId,
  CardDefinition,
  GameCatalog,
  MatchReplayTrace,
  ReplayEvent,
} from "../shared/contracts.ts";

/** Canonical fixture seed matching the first seed of the Disjoint Validation Split (10001..10200). */
export const DEFAULT_DEMO_SEED = 10001;

/** Authoritative single-number Tide Ledger balance patch: disable extra draw while keeping +2 Coin refund. */
export const CANONICAL_TIDE_LEDGER_DRAW_PATCH: BalancePatch = {
  patchId: "patch-tide-ledger-draw-0",
  title: "Remove Tide Ledger bonus draw (1 -> 0)",
  rationale:
    "Removing Tide Ledger's bonus card draw while keeping its +2 Coin refund (up to 3x/turn) stops self-refilling draw chains without erasing its Smuggler refund identity.",
  edits: [
    {
      cardId: "tide_ledger",
      field: "draw",
      from: 1,
      to: 0,
    },
  ],
};

/** Alternate single-number Tide Ledger balance patch (triggersPerTurn 3 -> 1). */
export const ALTERNATE_TIDE_LEDGER_CAP_PATCH: BalancePatch = {
  patchId: "patch-tide-ledger-cap-1",
  title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
  rationale:
    "Alternate patch: capping Tide Ledger to 1 trigger per turn removes runaway refund+draw combos.",
  edits: [
    {
      cardId: "tide_ledger",
      field: "triggersPerTurn",
      from: 3,
      to: 1,
    },
  ],
};

/** Default patched preset alias (points to authoritative draw 1 -> 0 patch). */
export const CANONICAL_TIDE_LEDGER_PATCH: BalancePatch = CANONICAL_TIDE_LEDGER_DRAW_PATCH;

export interface InteractiveSeatState {
  readonly seat: 1 | 2;
  readonly archetype: ArchetypeId;
  readonly coin: number;
  readonly cargo: number;
  readonly deck: readonly string[];
  readonly hand: readonly string[];
  readonly discard: readonly string[];
  readonly enginesInPlay: readonly string[];
  readonly rngSeed: number;
  readonly rngCalls: number;
}

export interface InteractivePlayState {
  readonly seed: number;
  readonly rulesVersion: "baseline" | "patched";
  readonly patchId: string | null;
  readonly turnNumber: number;
  readonly activeSeat: 1 | 2;
  readonly winCargo: number;
  readonly turnCap: number;
  readonly maxCoin: number;
  readonly turnCoinGain: number;
  readonly opponentBotPolicy: BotPolicyId;
  readonly cards: readonly CardDefinition[];
  readonly seats: readonly [InteractiveSeatState, InteractiveSeatState];
  readonly contrabandPlayedThisTurn: number;
  readonly engineTriggersUsed: Readonly<Record<string, number>>;
  readonly eventSeq: number;
  readonly events: readonly ReplayEvent[];
  readonly winnerSeat: 1 | 2 | null;
  readonly winnerArchetype: ArchetypeId | null;
  readonly winReason: MatchReplayTrace["winReason"] | null;
}

export interface CreateInteractiveSessionOptions {
  readonly seed?: number;
  readonly deckA?: ArchetypeId;
  readonly deckB?: ArchetypeId;
  readonly rulesVersion?: "baseline" | "patched";
  readonly patch?: BalancePatch | null;
  readonly opponentBotPolicy?: BotPolicyId;
  readonly catalog?: GameCatalog;
}

export interface LegalCardPlay {
  readonly handIndex: number;
  readonly card: CardDefinition;
  readonly legal: boolean;
  readonly reason?: string;
  readonly preview: {
    readonly coinCost: number;
    readonly expectedCargoGain: number;
    readonly comboMet: boolean;
    readonly matchingEngineIds: readonly string[];
    readonly cappedEngineIds: readonly string[];
  };
}

export interface DrawnCardInfo {
  readonly id: string;
  readonly name: string;
}

export interface PlayStepResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly state: InteractivePlayState;
  readonly newEvents: readonly ReplayEvent[];
  readonly drawnCards: readonly DrawnCardInfo[];
  readonly cappedEngines: readonly string[];
}

export interface TurnAdvanceResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly state: InteractivePlayState;
  readonly opponentEvents: readonly ReplayEvent[];
  readonly nextTurnStartEvents: readonly ReplayEvent[];
}

const DEFAULT_CATALOG = baseCatalogJson as unknown as GameCatalog;

function archetypeSalt(arch: ArchetypeId): number {
  if (arch === "smuggler") return 101;
  if (arch === "merchant") return 211;
  return 307;
}

function buildCardLookup(cards: readonly CardDefinition[]): Map<string, CardDefinition> {
  const map = new Map<string, CardDefinition>();
  for (const card of cards) map.set(card.id, card);
  return map;
}

function formatPatchedRulesText(card: CardDefinition): string {
  if (card.type === "engine") {
    const cap = card.triggersPerTurn ?? 1;
    const capLabel = cap === 1 ? "once/turn" : `up to ${cap}x/turn`;
    const triggerTag =
      card.archetype === "smuggler"
        ? "Contraband"
        : card.archetype === "merchant"
          ? "Trade"
          : "Patrol";
    const effects: string[] = [];
    if (card.cargo > 0) effects.push(`gain +${card.cargo} Cargo`);
    if ((card.coinRefund ?? 0) > 0) effects.push(`gain +${card.coinRefund} Coin`);
    if ((card.draw ?? 0) > 0) effects.push(`draw ${card.draw} card${card.draw === 1 ? "" : "s"}`);
    if ((card.taxCoin ?? 0) > 0) effects.push(`rival loses ${card.taxCoin} Coin`);
    return `Engine (${capLabel}): When you play a ${triggerTag} card, ${effects.join(" and ")}.`;
  }
  return card.rulesText;
}

function applyPatchPure(
  baseCards: readonly CardDefinition[],
  patch: BalancePatch | null | undefined
): CardDefinition[] {
  if (!patch) return baseCards.map((c) => ({ ...c, tags: [...c.tags] }));
  const map = new Map<string, CardDefinition>();
  for (const card of baseCards) {
    map.set(card.id, { ...card, tags: [...card.tags] });
  }
  for (const edit of patch.edits) {
    const existing = map.get(edit.cardId);
    if (!existing) {
      throw new Error(`Unknown cardId in patch: ${edit.cardId}`);
    }
    const updated: CardDefinition = {
      ...existing,
      [edit.field]: edit.to,
    };
    map.set(edit.cardId, {
      ...updated,
      rulesText: formatPatchedRulesText(updated),
    });
  }
  return baseCards.map((c) => map.get(c.id)!);
}

function deterministicShuffle(
  rngSeed: number,
  rngCalls: number,
  items: readonly string[]
): { shuffled: string[]; nextRngCalls: number } {
  const rng = createRng(rngSeed);
  for (let i = 0; i < rngCalls; i += 1) {
    rng.next();
  }
  const shuffled = rng.shuffle(items);
  const consumed = Math.max(0, items.length - 1);
  return { shuffled, nextRngCalls: rngCalls + consumed };
}

function drawCardsPure(
  seat: InteractiveSeatState,
  count: number
): { seat: InteractiveSeatState; drawn: string[] } {
  let deck = [...seat.deck];
  let hand = [...seat.hand];
  let discard = [...seat.discard];
  let rngCalls = seat.rngCalls;
  const drawn: string[] = [];

  for (let i = 0; i < count; i += 1) {
    if (deck.length === 0) {
      if (discard.length === 0) break;
      const res = deterministicShuffle(seat.rngSeed, rngCalls, discard);
      deck = res.shuffled;
      rngCalls = res.nextRngCalls;
      discard = [];
    }
    const cardId = deck.pop();
    if (cardId !== undefined) {
      hand.push(cardId);
      drawn.push(cardId);
    }
  }

  return {
    seat: { ...seat, deck, hand, discard, rngCalls },
    drawn,
  };
}

function startTurnPure(
  state: InteractivePlayState,
  seatNum: 1 | 2,
  turnNumber: number
): { state: InteractivePlayState; newEvents: ReplayEvent[] } {
  const cardMap = buildCardLookup(state.cards);
  const idx = seatNum - 1;
  let actor = state.seats[idx]!;
  const other = state.seats[idx === 0 ? 1 : 0]!;

  const coinBefore = actor.coin;
  const nextCoin = Math.min(state.maxCoin, actor.coin + state.turnCoinGain);
  const startCoinGain = nextCoin - coinBefore;
  actor = { ...actor, coin: nextCoin };

  const drawRes = drawCardsPure(actor, 1);
  actor = drawRes.seat;

  let seq = state.eventSeq;
  const newEvents: ReplayEvent[] = [];
  newEvents.push({
    seq: ++seq,
    kind: "turn_start",
    seat: actor.seat,
    coinDelta: startCoinGain,
    cargoDelta: 0,
    drawDelta: 0,
    coinAfter: actor.coin,
    cargoAfter: actor.cargo,
    note: `Turn ${turnNumber} start: +${startCoinGain} Coin (${actor.coin} Coin).`,
  });

  if (drawRes.drawn.length > 0) {
    const drawnCard = cardMap.get(drawRes.drawn[0]!)!;
    newEvents.push({
      seq: ++seq,
      kind: "draw",
      seat: actor.seat,
      cardId: drawnCard.id,
      cardName: drawnCard.name,
      coinDelta: 0,
      cargoDelta: 0,
      drawDelta: 1,
      coinAfter: actor.coin,
      cargoAfter: actor.cargo,
      note: `Drew ${drawnCard.name}.`,
    });
  }

  const nextSeats: readonly [InteractiveSeatState, InteractiveSeatState] =
    seatNum === 1 ? [actor, other] : [other, actor];

  return {
    state: {
      ...state,
      turnNumber,
      activeSeat: seatNum,
      seats: nextSeats,
      contrabandPlayedThisTurn: 0,
      engineTriggersUsed: {},
      eventSeq: seq,
      events: [...state.events, ...newEvents],
    },
    newEvents,
  };
}

/**
 * Create a deterministic local interactive Harbor Guild session ready for Seat 1's Turn 1.
 * Uses the exact frozen v1.0.0 deck shuffles, opening hands, and rules from `game/engine.ts`.
 */
export function createInteractiveSession(
  options: CreateInteractiveSessionOptions = {}
): InteractivePlayState {
  const catalog = options.catalog ?? DEFAULT_CATALOG;
  const seed = options.seed ?? DEFAULT_DEMO_SEED;
  const deckA: ArchetypeId = options.deckA ?? "smuggler";
  const deckB: ArchetypeId = options.deckB ?? "dockwarden";
  const rulesVersion = options.rulesVersion ?? "baseline";
  const opponentBotPolicy = options.opponentBotPolicy ?? "greedy-tempo";
  const effectivePatch =
    rulesVersion === "patched"
      ? (options.patch === undefined ? CANONICAL_TIDE_LEDGER_PATCH : options.patch)
      : null;

  const cards = applyPatchPure(catalog.cards, effectivePatch);
  const deckByArch = new Map(catalog.decks.map((d) => [d.id, d.cardIds]));

  const makeSeat = (seat: 1 | 2, archetype: ArchetypeId): InteractiveSeatState => {
    const mirrorOffset = deckA === deckB && seat === 2 ? 997 : 0;
    const rngSeed = hashSeed(seed, archetypeSalt(archetype) + mirrorOffset);
    const initialCardIds = deckByArch.get(archetype);
    if (!initialCardIds) {
      throw new Error(`Missing deck for archetype: ${archetype}`);
    }
    const { shuffled, nextRngCalls } = deterministicShuffle(rngSeed, 0, initialCardIds);
    const baseSeat: InteractiveSeatState = {
      seat,
      archetype,
      coin: seat === 2 ? catalog.p2StartingCoin : 0,
      cargo: 0,
      deck: shuffled,
      hand: [],
      discard: [],
      enginesInPlay: [],
      rngSeed,
      rngCalls: nextRngCalls,
    };
    return drawCardsPure(baseSeat, catalog.startingHandSize).seat;
  };

  const seat1 = makeSeat(1, deckA);
  const seat2 = makeSeat(2, deckB);

  const initial: InteractivePlayState = {
    seed,
    rulesVersion,
    patchId: effectivePatch?.patchId ?? null,
    turnNumber: 1,
    activeSeat: 1,
    winCargo: catalog.winCargo,
    turnCap: catalog.turnCap,
    maxCoin: catalog.maxCoin,
    turnCoinGain: catalog.turnCoinGain,
    opponentBotPolicy,
    cards,
    seats: [seat1, seat2],
    contrabandPlayedThisTurn: 0,
    engineTriggersUsed: {},
    eventSeq: 0,
    events: [],
    winnerSeat: null,
    winnerArchetype: null,
    winReason: null,
  };

  return startTurnPure(initial, 1, 1).state;
}

/** Return the active (baseline or patched) CardDefinition for a given cardId. */
export function getInteractiveCardDefinition(
  state: InteractivePlayState,
  cardId: string
): CardDefinition {
  const card = state.cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`Unknown cardId: ${cardId}`);
  return card;
}

/**
 * Inspect every card currently in the active player's hand with legality, reason, and exact preview.
 */
export function getLegalPlays(state: InteractivePlayState): LegalCardPlay[] {
  const cardMap = buildCardLookup(state.cards);
  const actor = state.seats[state.activeSeat - 1]!;
  const opponent = state.seats[state.activeSeat === 1 ? 1 : 0]!;

  return actor.hand.map((cardId, handIndex) => {
    const card = cardMap.get(cardId)!;
    let legal = true;
    let reason: string | undefined;

    if (state.winnerSeat !== null) {
      legal = false;
      reason = "Match finished";
    } else if (card.cost > actor.coin) {
      legal = false;
      reason = `Not enough Coin (needs ${card.cost}c, have ${actor.coin}c)`;
    } else if (card.type === "engine" && actor.enginesInPlay.includes(card.id)) {
      legal = false;
      reason = "Engine already in play";
    }

    const comboMet =
      card.type === "action" &&
      isComboMet(card, {
        contrabandPlayedThisTurn: state.contrabandPlayedThisTurn,
        enginesInPlayCount: actor.enginesInPlay.length,
        actorCargo: actor.cargo,
        opponentCargo: opponent.cargo,
      });

    let expectedCargoGain = card.type === "action" ? card.cargo + (comboMet ? (card.comboBonus ?? 0) : 0) : 0;
    const matchingEngineIds: string[] = [];
    const cappedEngineIds: string[] = [];

    if (card.type === "action") {
      for (const engId of actor.enginesInPlay) {
        const eng = cardMap.get(engId)!;
        if (!engineMatchesAction(eng, card)) continue;
        const used = state.engineTriggersUsed[eng.id] ?? 0;
        const cap = eng.triggersPerTurn ?? 1;
        if (used < cap) {
          matchingEngineIds.push(eng.id);
          expectedCargoGain += eng.cargo ?? 0;
        } else {
          cappedEngineIds.push(eng.id);
        }
      }
    }

    return {
      handIndex,
      card,
      legal,
      reason,
      preview: {
        coinCost: card.cost,
        expectedCargoGain,
        comboMet,
        matchingEngineIds,
        cappedEngineIds,
      },
    };
  });
}

/**
 * Play one card from the active player's hand by index, validating exact engine legality
 * and returning updated immutable state, emitted ReplayEvents, drawn cards, and any capped engines.
 */
export function playCardFromHand(
  state: InteractivePlayState,
  handIndex: number
): PlayStepResult {
  if (state.winnerSeat !== null) {
    return { ok: false, error: "Match already finished.", state, newEvents: [], drawnCards: [], cappedEngines: [] };
  }

  const cardMap = buildCardLookup(state.cards);
  const idx = state.activeSeat - 1;
  let actor = state.seats[idx]!;
  let opponent = state.seats[idx === 0 ? 1 : 0]!;

  if (handIndex < 0 || handIndex >= actor.hand.length) {
    return {
      ok: false,
      error: `Invalid handIndex ${handIndex} (hand size ${actor.hand.length}).`,
      state,
      newEvents: [],
      drawnCards: [],
      cappedEngines: [],
    };
  }

  const cardId = actor.hand[handIndex]!;
  const card = cardMap.get(cardId)!;

  if (card.cost > actor.coin) {
    return {
      ok: false,
      error: `Illegal play: ${card.name} costs ${card.cost} Coin, but seat ${actor.seat} has ${actor.coin}.`,
      state,
      newEvents: [],
      drawnCards: [],
      cappedEngines: [],
    };
  }
  if (card.type === "engine" && actor.enginesInPlay.includes(card.id)) {
    return {
      ok: false,
      error: `Illegal duplicate engine: ${card.name} is already in play.`,
      state,
      newEvents: [],
      drawnCards: [],
      cappedEngines: [],
    };
  }

  const nextHand = [...actor.hand];
  nextHand.splice(handIndex, 1);
  actor = {
    ...actor,
    hand: nextHand,
    coin: actor.coin - card.cost,
  };

  let seq = state.eventSeq;
  const newEvents: ReplayEvent[] = [];
  const drawnCards: DrawnCardInfo[] = [];
  const cappedEngines: string[] = [];
  let contrabandPlayedThisTurn = state.contrabandPlayedThisTurn;
  const engineTriggersUsed: Record<string, number> = { ...state.engineTriggersUsed };

  if (card.type === "engine") {
    actor = { ...actor, enginesInPlay: [...actor.enginesInPlay, card.id] };
    newEvents.push({
      seq: ++seq,
      kind: "play_card",
      seat: actor.seat,
      cardId: card.id,
      cardName: card.name,
      coinDelta: -card.cost,
      cargoDelta: 0,
      drawDelta: 0,
      coinAfter: actor.coin,
      cargoAfter: actor.cargo,
      note: `Deployed Engine ${card.name} (-${card.cost} Coin).`,
    });
  } else {
    const baseCargo = card.cargo;
    const comboMet = isComboMet(card, {
      contrabandPlayedThisTurn,
      enginesInPlayCount: actor.enginesInPlay.length,
      actorCargo: actor.cargo,
      opponentCargo: opponent.cargo,
    });
    const bonusCargo = comboMet ? (card.comboBonus ?? 0) : 0;

    const coinBeforeGain = actor.coin;
    const coinAfterGain =
      (card.coinGain ?? 0) > 0
        ? Math.min(state.maxCoin, actor.coin + (card.coinGain ?? 0))
        : actor.coin;
    const gainedCoin = coinAfterGain - coinBeforeGain;

    actor = {
      ...actor,
      cargo: actor.cargo + baseCargo,
      coin: coinAfterGain,
    };

    let actionDrawn: string[] = [];
    if ((card.draw ?? 0) > 0) {
      const drawRes = drawCardsPure(actor, card.draw ?? 0);
      actor = drawRes.seat;
      actionDrawn = drawRes.drawn;
      for (const id of actionDrawn) {
        drawnCards.push({ id, name: cardMap.get(id)!.name });
      }
    }

    const parts: string[] = [`Played ${card.name} (-${card.cost} Coin)`];
    if (baseCargo > 0) parts.push(`+${baseCargo} Cargo`);
    if (gainedCoin > 0) parts.push(`+${gainedCoin} Coin`);
    if (actionDrawn.length > 0) parts.push(`draw ${actionDrawn.length}`);
    newEvents.push({
      seq: ++seq,
      kind: "play_card",
      seat: actor.seat,
      cardId: card.id,
      cardName: card.name,
      coinDelta: gainedCoin - card.cost,
      cargoDelta: baseCargo,
      drawDelta: actionDrawn.length,
      coinAfter: actor.coin,
      cargoAfter: actor.cargo,
      note: parts.join(", ") + ".",
    });

    if (bonusCargo > 0) {
      actor = { ...actor, cargo: actor.cargo + bonusCargo };
      newEvents.push({
        seq: ++seq,
        kind: "combo_bonus",
        seat: actor.seat,
        cardId: card.id,
        cardName: card.name,
        coinDelta: 0,
        cargoDelta: bonusCargo,
        drawDelta: 0,
        coinAfter: actor.coin,
        cargoAfter: actor.cargo,
        note: `${card.name} combo bonus: +${bonusCargo} Cargo (${actor.cargo} total).`,
      });
    }

    if ((card.taxCoin ?? 0) > 0) {
      const beforeOpp = opponent.coin;
      const afterOpp = Math.max(0, opponent.coin - (card.taxCoin ?? 0));
      const taxed = beforeOpp - afterOpp;
      opponent = { ...opponent, coin: afterOpp };
      if (taxed > 0) {
        newEvents.push({
          seq: ++seq,
          kind: "tax",
          seat: opponent.seat,
          sourceCardId: card.id,
          sourceCardName: card.name,
          coinDelta: -taxed,
          cargoDelta: 0,
          drawDelta: 0,
          coinAfter: opponent.coin,
          cargoAfter: opponent.cargo,
          note: `${card.name} taxed rival -${taxed} Coin (${opponent.coin} Coin left).`,
        });
      }
    }

    actor = { ...actor, discard: [...actor.discard, card.id] };

    for (const engineId of actor.enginesInPlay) {
      const engine = cardMap.get(engineId)!;
      if (!engineMatchesAction(engine, card)) continue;

      const used = engineTriggersUsed[engine.id] ?? 0;
      const cap = engine.triggersPerTurn ?? 1;
      if (used >= cap) {
        cappedEngines.push(engine.id);
        continue;
      }

      const triggerIdx = used + 1;
      engineTriggersUsed[engine.id] = triggerIdx;

      const cBefore = actor.coin;
      const cAfter =
        (engine.coinRefund ?? 0) > 0
          ? Math.min(state.maxCoin, actor.coin + (engine.coinRefund ?? 0))
          : actor.coin;
      const tCoin = cAfter - cBefore;
      const tCargo = engine.cargo ?? 0;
      actor = { ...actor, coin: cAfter, cargo: actor.cargo + tCargo };

      let tDrawn: string[] = [];
      if ((engine.draw ?? 0) > 0) {
        const drawRes = drawCardsPure(actor, engine.draw ?? 0);
        actor = drawRes.seat;
        tDrawn = drawRes.drawn;
        for (const id of tDrawn) {
          drawnCards.push({ id, name: cardMap.get(id)!.name });
        }
      }

      let tTax = 0;
      if ((engine.taxCoin ?? 0) > 0) {
        const oppBefore = opponent.coin;
        const oppAfter = Math.max(0, opponent.coin - (engine.taxCoin ?? 0));
        tTax = oppBefore - oppAfter;
        opponent = { ...opponent, coin: oppAfter };
      }

      const tParts: string[] = [];
      if (tCargo > 0) tParts.push(`+${tCargo} Cargo`);
      if (tCoin > 0) tParts.push(`+${tCoin} Coin`);
      if (tDrawn.length > 0) tParts.push(`draw ${tDrawn.length}`);
      if (tTax > 0) tParts.push(`rival -${tTax} Coin`);
      newEvents.push({
        seq: ++seq,
        kind: "engine_trigger",
        seat: actor.seat,
        cardId: engine.id,
        cardName: engine.name,
        sourceCardId: card.id,
        sourceCardName: card.name,
        coinDelta: tCoin,
        cargoDelta: tCargo,
        drawDelta: tDrawn.length,
        coinAfter: actor.coin,
        cargoAfter: actor.cargo,
        note: `${engine.name} trigger #${triggerIdx}/${cap} (from ${card.name}): ${tParts.join(", ")}.`,
      });
    }

    if (card.tags.includes("contraband")) {
      contrabandPlayedThisTurn += 1;
    }
  }

  let winnerSeat: 1 | 2 | null = state.winnerSeat;
  let winnerArchetype: ArchetypeId | null = state.winnerArchetype;
  let winReason: MatchReplayTrace["winReason"] | null = state.winReason;

  if (actor.cargo >= state.winCargo) {
    winnerSeat = actor.seat;
    winnerArchetype = actor.archetype;
    winReason = "cargo_goal";
    newEvents.push({
      seq: ++seq,
      kind: "win",
      seat: actor.seat,
      coinDelta: 0,
      cargoDelta: 0,
      drawDelta: 0,
      coinAfter: actor.coin,
      cargoAfter: actor.cargo,
      note: `Seat ${actor.seat} (${actor.archetype}) reached ${actor.cargo} Cargo and won!`,
    });
  }

  const nextSeats: readonly [InteractiveSeatState, InteractiveSeatState] =
    state.activeSeat === 1 ? [actor, opponent] : [opponent, actor];

  return {
    ok: true,
    state: {
      ...state,
      seats: nextSeats,
      contrabandPlayedThisTurn,
      engineTriggersUsed,
      eventSeq: seq,
      events: [...state.events, ...newEvents],
      winnerSeat,
      winnerArchetype,
      winReason,
    },
    newEvents,
    drawnCards,
    cappedEngines,
  };
}

/**
 * End Seat 1's turn, resolve Seat 2's deterministic turn via the existing heuristic bot policy,
 * check turn-cap tiebreakers, and start Seat 1's next turn if the match is still live.
 */
export function endHumanTurnAndResolveOpponent(
  state: InteractivePlayState
): TurnAdvanceResult {
  if (state.winnerSeat !== null) {
    return {
      ok: false,
      error: "Match already finished.",
      state,
      opponentEvents: [],
      nextTurnStartEvents: [],
    };
  }
  if (state.activeSeat !== 1) {
    return {
      ok: false,
      error: "Only Seat 1 can call endHumanTurnAndResolveOpponent.",
      state,
      opponentEvents: [],
      nextTurnStartEvents: [],
    };
  }

  const cardMap = buildCardLookup(state.cards);
  const p1 = state.seats[0];
  let seq = state.eventSeq;
  const p1EndEvent: ReplayEvent = {
    seq: ++seq,
    kind: "turn_end",
    seat: 1,
    coinDelta: 0,
    cargoDelta: 0,
    drawDelta: 0,
    coinAfter: p1.coin,
    cargoAfter: p1.cargo,
    note: `End of Turn ${state.turnNumber}: ${p1.coin} Coin, ${p1.cargo} Cargo.`,
  };

  let cur: InteractivePlayState = {
    ...state,
    eventSeq: seq,
    events: [...state.events, p1EndEvent],
  };

  const oppEvents: ReplayEvent[] = [];
  const oppStart = startTurnPure(cur, 2, state.turnNumber);
  cur = oppStart.state;
  oppEvents.push(...oppStart.newEvents);

  for (let step = 0; step < 16 && cur.winnerSeat === null; step += 1) {
    const actor = cur.seats[1];
    const opponent = cur.seats[0];
    const chosenIdx = chooseCardIndex({
      policy: cur.opponentBotPolicy,
      turnNumber: cur.turnNumber,
      winCargo: cur.winCargo,
      turnCap: cur.turnCap,
      actorArchetype: actor.archetype,
      actorCoin: actor.coin,
      actorCargo: actor.cargo,
      opponentCoin: opponent.coin,
      opponentCargo: opponent.cargo,
      hand: actor.hand.map((id) => cardMap.get(id)!),
      enginesInPlay: actor.enginesInPlay.map((id) => cardMap.get(id)!),
      contrabandPlayedThisTurn: cur.contrabandPlayedThisTurn,
      engineTriggersUsed: cur.engineTriggersUsed,
    });
    if (chosenIdx < 0) break;
    const stepRes = playCardFromHand(cur, chosenIdx);
    if (!stepRes.ok) break;
    cur = stepRes.state;
    oppEvents.push(...stepRes.newEvents);
  }

  if (cur.winnerSeat === null) {
    const p2 = cur.seats[1];
    const endEv: ReplayEvent = {
      seq: cur.eventSeq + 1,
      kind: "turn_end",
      seat: 2,
      coinDelta: 0,
      cargoDelta: 0,
      drawDelta: 0,
      coinAfter: p2.coin,
      cargoAfter: p2.cargo,
      note: `End of Turn ${cur.turnNumber}: ${p2.coin} Coin, ${p2.cargo} Cargo.`,
    };
    cur = { ...cur, eventSeq: endEv.seq, events: [...cur.events, endEv] };
    oppEvents.push(endEv);
  }

  // Check Turn-12 cap tiebreaker
  if (cur.winnerSeat === null && cur.turnNumber >= cur.turnCap) {
    const [s1, s2] = cur.seats;
    let winnerSeat: 1 | 2;
    let winReason: MatchReplayTrace["winReason"];
    if (s1.cargo !== s2.cargo) {
      winnerSeat = s1.cargo > s2.cargo ? 1 : 2;
      winReason = "turn_cap_cargo";
    } else if (s1.coin !== s2.coin) {
      winnerSeat = s1.coin > s2.coin ? 1 : 2;
      winReason = "turn_cap_coin";
    } else {
      winnerSeat = 2;
      winReason = "turn_cap_tiebreak";
    }
    const winner = cur.seats[winnerSeat - 1]!;
    cur = {
      ...cur,
      winnerSeat,
      winnerArchetype: winner.archetype,
      winReason,
    };
    return { ok: true, state: cur, opponentEvents: oppEvents, nextTurnStartEvents: [] };
  }

  if (cur.winnerSeat !== null) {
    return { ok: true, state: cur, opponentEvents: oppEvents, nextTurnStartEvents: [] };
  }

  const nextStart = startTurnPure(cur, 1, cur.turnNumber + 1);
  return {
    ok: true,
    state: nextStart.state,
    opponentEvents: oppEvents,
    nextTurnStartEvents: nextStart.newEvents,
  };
}
