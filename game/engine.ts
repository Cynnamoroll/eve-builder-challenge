import { chooseCardIndex, engineMatchesAction, isComboMet } from "./bots.ts";
import { buildCardMap, getDeckMap, loadBaseCatalog } from "./catalog.ts";
import { createRng, hashSeed, type SeededRng } from "./rng.ts";
import type {
  ArchetypeId,
  BotPolicyId,
  CardDefinition,
  GameCatalog,
  MatchReplayTrace,
  PlayerSnapshot,
  ReplayEvent,
  ReplayTurn,
} from "../shared/contracts.ts";

export interface RunMatchInput {
  readonly seed: number;
  readonly deckA: ArchetypeId;
  readonly deckB: ArchetypeId;
  readonly sideSwapIndex: 0 | 1;
  readonly botPolicy: BotPolicyId;
  readonly rulesVersion: "baseline" | "patched";
  readonly catalog?: GameCatalog;
  readonly cardsOverride?: readonly CardDefinition[];
  readonly recordReplay?: boolean;
}

export interface InternalMatchOutcome {
  readonly seed: number;
  readonly sideSwapIndex: 0 | 1;
  readonly deckA: ArchetypeId;
  readonly deckB: ArchetypeId;
  readonly p1Archetype: ArchetypeId;
  readonly p2Archetype: ArchetypeId;
  readonly botPolicy: BotPolicyId;
  readonly winnerSeat: 1 | 2;
  readonly winnerArchetype: ArchetypeId;
  readonly deckAScore: 0 | 1;
  readonly winTurn: number;
  readonly reachedTurnCap: boolean;
  readonly winReason: MatchReplayTrace["winReason"];
  readonly finalScore: MatchReplayTrace["finalScore"];
  readonly maxSingleTurnCargo: readonly [number, number];
  readonly engineTriggersBySeat: readonly [number, number];
  readonly cardPlayTurnsBySeat: readonly [Map<string, number[]>, Map<string, number[]>];
  readonly sameTurnCoPlaysBySeat: readonly [Set<string>, Set<string>];
  readonly replay?: MatchReplayTrace;
}

interface SeatState {
  readonly seat: 1 | 2;
  readonly archetype: ArchetypeId;
  readonly botPolicy: BotPolicyId;
  coin: number;
  cargo: number;
  deck: string[];
  hand: string[];
  discard: string[];
  enginesInPlay: string[];
  rng: SeededRng;
  cardPlayTurns: Map<string, number[]>;
  sameTurnCoPlays: Set<string>;
  engineTriggerCount: number;
  maxSingleTurnCargo: number;
}

function archetypeSalt(arch: ArchetypeId): number {
  if (arch === "smuggler") return 101;
  if (arch === "merchant") return 211;
  return 307;
}

function drawFromDeck(seat: SeatState, count: number): string[] {
  const drawn: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (seat.deck.length === 0) {
      if (seat.discard.length === 0) break;
      seat.deck = seat.rng.shuffle(seat.discard);
      seat.discard = [];
    }
    const cardId = seat.deck.pop();
    if (cardId !== undefined) {
      seat.hand.push(cardId);
      drawn.push(cardId);
    }
  }
  return drawn;
}

function snapshotOf(s: SeatState): PlayerSnapshot {
  return {
    seat: s.seat,
    archetype: s.archetype,
    botPolicy: s.botPolicy,
    coin: s.coin,
    cargo: s.cargo,
    handCount: s.hand.length,
    deckCount: s.deck.length,
    discardCount: s.discard.length,
    enginesInPlay: [...s.enginesInPlay],
  };
}

export function runMatch(input: RunMatchInput): InternalMatchOutcome {
  const baseCatalog = input.catalog ?? loadBaseCatalog();
  const cards = input.cardsOverride ?? baseCatalog.cards;
  const cardMap = buildCardMap(cards);
  const deckMap = getDeckMap(baseCatalog.decks);
  const recordReplay = input.recordReplay ?? false;

  const p1Arch: ArchetypeId = input.sideSwapIndex === 0 ? input.deckA : input.deckB;
  const p2Arch: ArchetypeId = input.sideSwapIndex === 0 ? input.deckB : input.deckA;
  const seatArchs: readonly [ArchetypeId, ArchetypeId] = [p1Arch, p2Arch];

  // Each deck gets the same deterministic shuffle on a given seed regardless of going 1st or 2nd,
  // isolating turn-order advantage cleanly across side-swapped pairs.
  const seats: [SeatState, SeatState] = [0, 1].map((idx) => {
    const seat = (idx + 1) as 1 | 2;
    const archetype = seatArchs[idx]!;
    const mirrorOffset = p1Arch === p2Arch ? idx * 997 : 0;
    const rng = createRng(hashSeed(input.seed, archetypeSalt(archetype) + mirrorOffset));
    const deck = rng.shuffle(deckMap[archetype].cardIds);
    const state: SeatState = {
      seat,
      archetype,
      botPolicy: input.botPolicy,
      coin: seat === 2 ? baseCatalog.p2StartingCoin : 0,
      cargo: 0,
      deck,
      hand: [],
      discard: [],
      enginesInPlay: [],
      rng,
      cardPlayTurns: new Map<string, number[]>(),
      sameTurnCoPlays: new Set<string>(),
      engineTriggerCount: 0,
      maxSingleTurnCargo: 0,
    };
    drawFromDeck(state, baseCatalog.startingHandSize);
    return state;
  }) as [SeatState, SeatState];

  const turns: ReplayTurn[] = [];
  let winnerSeat: 1 | 2 | null = null;
  let winReason: MatchReplayTrace["winReason"] = "cargo_goal";
  let winTurn = 1;
  let peakTurnDescription = "";
  let peakTurnCargo = -1;

  outer: for (let turnNumber = 1; turnNumber <= baseCatalog.turnCap; turnNumber += 1) {
    winTurn = turnNumber;

    for (let idx = 0; idx < 2; idx += 1) {
      const actor = seats[idx]!;
      const opponent = seats[idx === 0 ? 1 : 0]!;
      const startState = recordReplay
        ? { p1: snapshotOf(seats[0]), p2: snapshotOf(seats[1]) }
        : null;
      const events: ReplayEvent[] = [];
      let seq = 0;

      const coinBeforeStart = actor.coin;
      actor.coin = Math.min(baseCatalog.maxCoin, actor.coin + baseCatalog.turnCoinGain);
      const startCoinGain = actor.coin - coinBeforeStart;
      const drawnAtStart = drawFromDeck(actor, 1);

      if (recordReplay) {
        events.push({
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
        if (drawnAtStart.length > 0) {
          const drawnCard = cardMap.get(drawnAtStart[0]!)!;
          events.push({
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
      }

      const cargoAtTurnStart = actor.cargo;
      let contrabandPlayedThisTurn = 0;
      const engineTriggersUsed: Record<string, number> = {};
      const cardsPlayedThisTurn: string[] = [];

      for (let step = 0; step < 16; step += 1) {
        const handCards = actor.hand.map((id) => cardMap.get(id)!);
        const engineCards = actor.enginesInPlay.map((id) => cardMap.get(id)!);

        const chosenIdx = chooseCardIndex({
          policy: actor.botPolicy,
          turnNumber,
          winCargo: baseCatalog.winCargo,
          turnCap: baseCatalog.turnCap,
          actorArchetype: actor.archetype,
          actorCoin: actor.coin,
          actorCargo: actor.cargo,
          opponentCoin: opponent.coin,
          opponentCargo: opponent.cargo,
          hand: handCards,
          enginesInPlay: engineCards,
          contrabandPlayedThisTurn,
          engineTriggersUsed,
        });

        if (chosenIdx < 0) break;

        const cardId = actor.hand.splice(chosenIdx, 1)[0]!;
        const card = cardMap.get(cardId)!;

        if (card.cost > actor.coin) {
          throw new Error(`Illegal play: ${card.id} costs ${card.cost}, actor has ${actor.coin}`);
        }
        if (card.type === "engine" && actor.enginesInPlay.includes(card.id)) {
          throw new Error(`Illegal duplicate engine: ${card.id}`);
        }

        actor.coin -= card.cost;
        cardsPlayedThisTurn.push(card.id);
        let playTurns = actor.cardPlayTurns.get(card.id);
        if (!playTurns) {
          playTurns = [];
          actor.cardPlayTurns.set(card.id, playTurns);
        }
        playTurns.push(turnNumber);

        if (card.type === "engine") {
          actor.enginesInPlay.push(card.id);
          if (recordReplay) {
            events.push({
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
          }
        } else {
          const baseCargo = card.cargo;
          const comboMet = isComboMet(card, {
            contrabandPlayedThisTurn,
            enginesInPlayCount: actor.enginesInPlay.length,
            actorCargo: actor.cargo,
            opponentCargo: opponent.cargo,
          });
          const bonusCargo = comboMet ? (card.comboBonus ?? 0) : 0;

          actor.cargo += baseCargo;
          const coinBeforeGain = actor.coin;
          if ((card.coinGain ?? 0) > 0) {
            actor.coin = Math.min(baseCatalog.maxCoin, actor.coin + (card.coinGain ?? 0));
          }
          const gainedCoin = actor.coin - coinBeforeGain;
          const drawnCards = (card.draw ?? 0) > 0 ? drawFromDeck(actor, card.draw ?? 0) : [];

          if (recordReplay) {
            const parts: string[] = [`Played ${card.name} (-${card.cost} Coin)`];
            if (baseCargo > 0) parts.push(`+${baseCargo} Cargo`);
            if (gainedCoin > 0) parts.push(`+${gainedCoin} Coin`);
            if (drawnCards.length > 0) parts.push(`draw ${drawnCards.length}`);
            events.push({
              seq: ++seq,
              kind: "play_card",
              seat: actor.seat,
              cardId: card.id,
              cardName: card.name,
              coinDelta: gainedCoin - card.cost,
              cargoDelta: baseCargo,
              drawDelta: drawnCards.length,
              coinAfter: actor.coin,
              cargoAfter: actor.cargo,
              note: parts.join(", ") + ".",
            });
          }

          if (bonusCargo > 0) {
            actor.cargo += bonusCargo;
            if (recordReplay) {
              events.push({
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
          }

          if ((card.taxCoin ?? 0) > 0) {
            const beforeOpp = opponent.coin;
            opponent.coin = Math.max(0, opponent.coin - (card.taxCoin ?? 0));
            const taxed = beforeOpp - opponent.coin;
            if (recordReplay && taxed > 0) {
              events.push({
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

          actor.discard.push(card.id);

          // Resolve matching guild engines in play.
          for (const engineId of actor.enginesInPlay) {
            const engine = cardMap.get(engineId)!;
            const used = engineTriggersUsed[engine.id] ?? 0;
            const cap = engine.triggersPerTurn ?? 1;
            if (used < cap && engineMatchesAction(engine, card)) {
              const triggerIdx = used + 1;
              engineTriggersUsed[engine.id] = triggerIdx;
              actor.engineTriggerCount += 1;

              const cBefore = actor.coin;
              if ((engine.coinRefund ?? 0) > 0) {
                actor.coin = Math.min(baseCatalog.maxCoin, actor.coin + (engine.coinRefund ?? 0));
              }
              const tCoin = actor.coin - cBefore;
              const tCargo = engine.cargo ?? 0;
              if (tCargo > 0) actor.cargo += tCargo;
              const tDrawn = (engine.draw ?? 0) > 0 ? drawFromDeck(actor, engine.draw ?? 0) : [];

              let tTax = 0;
              if ((engine.taxCoin ?? 0) > 0) {
                const oppBefore = opponent.coin;
                opponent.coin = Math.max(0, opponent.coin - (engine.taxCoin ?? 0));
                tTax = oppBefore - opponent.coin;
              }

              if (recordReplay) {
                const tParts: string[] = [];
                if (tCargo > 0) tParts.push(`+${tCargo} Cargo`);
                if (tCoin > 0) tParts.push(`+${tCoin} Coin`);
                if (tDrawn.length > 0) tParts.push(`draw ${tDrawn.length}`);
                if (tTax > 0) tParts.push(`rival -${tTax} Coin`);
                events.push({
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
            }
          }

          if (card.tags.includes("contraband")) {
            contrabandPlayedThisTurn += 1;
          }
        }

        if (actor.cargo >= baseCatalog.winCargo) {
          winnerSeat = actor.seat;
          winReason = "cargo_goal";
          if (recordReplay) {
            events.push({
              seq: ++seq,
              kind: "win",
              seat: actor.seat,
              coinDelta: 0,
              cargoDelta: 0,
              drawDelta: 0,
              coinAfter: actor.coin,
              cargoAfter: actor.cargo,
              note: `${actor.archetype} reached ${actor.cargo}/${baseCatalog.winCargo} Cargo on Turn ${turnNumber} and won!`,
            });
          }
          break;
        }
      }

      // Record unique same-turn co-play pairs for this actor.
      const uniqueTurnCards = [...new Set(cardsPlayedThisTurn)].sort();
      for (let i = 0; i < uniqueTurnCards.length; i += 1) {
        for (let j = i + 1; j < uniqueTurnCards.length; j += 1) {
          actor.sameTurnCoPlays.add(`${uniqueTurnCards[i]!}+${uniqueTurnCards[j]!}`);
        }
      }

      const turnCargoDelta = actor.cargo - cargoAtTurnStart;
      if (turnCargoDelta > actor.maxSingleTurnCargo) {
        actor.maxSingleTurnCargo = turnCargoDelta;
      }
      if (recordReplay && turnCargoDelta > peakTurnCargo) {
        peakTurnCargo = turnCargoDelta;
        peakTurnDescription = `Turn ${turnNumber}: ${actor.archetype} gained +${turnCargoDelta} Cargo (${cardsPlayedThisTurn.length} plays)`;
      }

      if (recordReplay) {
        if (winnerSeat === null) {
          events.push({
            seq: ++seq,
            kind: "turn_end",
            seat: actor.seat,
            coinDelta: 0,
            cargoDelta: 0,
            drawDelta: 0,
            coinAfter: actor.coin,
            cargoAfter: actor.cargo,
            note: `End of Turn ${turnNumber}: ${actor.coin} Coin, ${actor.cargo} Cargo.`,
          });
        }
        turns.push({
          turnNumber,
          activeSeat: actor.seat,
          activeArchetype: actor.archetype,
          startState: startState!,
          events,
          endState: { p1: snapshotOf(seats[0]), p2: snapshotOf(seats[1]) },
        });
      }

      if (winnerSeat !== null) {
        break outer;
      }
    }
  }

  const reachedTurnCap = winnerSeat === null;
  if (winnerSeat === null) {
    if (seats[0].cargo > seats[1].cargo) {
      winnerSeat = 1;
      winReason = "turn_cap_cargo";
    } else if (seats[1].cargo > seats[0].cargo) {
      winnerSeat = 2;
      winReason = "turn_cap_cargo";
    } else if (seats[0].coin > seats[1].coin) {
      winnerSeat = 1;
      winReason = "turn_cap_coin";
    } else if (seats[1].coin > seats[0].coin) {
      winnerSeat = 2;
      winReason = "turn_cap_coin";
    } else {
      // Deterministic tiebreak favoring P2 on exact turn-cap tie.
      winnerSeat = 2;
      winReason = "turn_cap_tiebreak";
    }
  }

  const winnerArchetype = seats[winnerSeat - 1]!.archetype;
  const deckASeat: 1 | 2 = input.sideSwapIndex === 0 ? 1 : 2;
  const deckAScore: 0 | 1 = winnerSeat === deckASeat ? 1 : 0;

  const finalScore = {
    p1Cargo: seats[0].cargo,
    p2Cargo: seats[1].cargo,
    p1Coin: seats[0].coin,
    p2Coin: seats[1].coin,
  };

  const replay: MatchReplayTrace | undefined = recordReplay
    ? {
        matchId: `${input.rulesVersion}-s${input.seed}-${p1Arch}-vs-${p2Arch}-swap${input.sideSwapIndex}`,
        seed: input.seed,
        sideSwapIndex: input.sideSwapIndex,
        rulesVersion: input.rulesVersion,
        p1Archetype: p1Arch,
        p2Archetype: p2Arch,
        p1Bot: input.botPolicy,
        p2Bot: input.botPolicy,
        winnerSeat,
        winnerArchetype,
        winReason,
        winTurn,
        finalScore,
        highlightSummary:
          peakTurnDescription ||
          `${winnerArchetype} won on Turn ${winTurn} (${finalScore.p1Cargo}-${finalScore.p2Cargo} Cargo).`,
        turns,
      }
    : undefined;

  return {
    seed: input.seed,
    sideSwapIndex: input.sideSwapIndex,
    deckA: input.deckA,
    deckB: input.deckB,
    p1Archetype: p1Arch,
    p2Archetype: p2Arch,
    botPolicy: input.botPolicy,
    winnerSeat,
    winnerArchetype,
    deckAScore,
    winTurn,
    reachedTurnCap,
    winReason,
    finalScore,
    maxSingleTurnCargo: [seats[0].maxSingleTurnCargo, seats[1].maxSingleTurnCargo],
    engineTriggersBySeat: [seats[0].engineTriggerCount, seats[1].engineTriggerCount],
    cardPlayTurnsBySeat: [seats[0].cardPlayTurns, seats[1].cardPlayTurns],
    sameTurnCoPlaysBySeat: [seats[0].sameTurnCoPlays, seats[1].sameTurnCoPlays],
    ...(replay ? { replay } : {}),
  };
}
