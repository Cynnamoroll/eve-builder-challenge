import test from "node:test";
import assert from "node:assert/strict";
import {
  ALTERNATE_TIDE_LEDGER_CAP_PATCH,
  CANONICAL_TIDE_LEDGER_DRAW_PATCH,
  DEFAULT_DEMO_SEED,
  createInteractiveSession,
  endHumanTurnAndResolveOpponent,
  getInteractiveCardDefinition,
  getLegalPlays,
  playCardFromHand,
} from "../play-adapter.ts";
import { loadBaseCatalog, buildCardMap } from "../catalog.ts";
import { applyBalancePatch } from "../patch.ts";
import { chooseCardIndex } from "../bots.ts";
import { runMatch } from "../engine.ts";

test("play-adapter matches runMatch bit-for-bit on seed 10001 (baseline, draw 1->0, and cap 3->1)", () => {
  const catalog = loadBaseCatalog();

  const cases = [
    { label: "baseline", rulesVersion: "baseline" as const, patch: null },
    { label: "draw-0", rulesVersion: "patched" as const, patch: CANONICAL_TIDE_LEDGER_DRAW_PATCH },
    { label: "cap-1", rulesVersion: "patched" as const, patch: ALTERNATE_TIDE_LEDGER_CAP_PATCH },
  ];

  for (const c of cases) {
    const cardsOverride = c.patch ? applyBalancePatch(c.patch, catalog).cards : catalog.cards;
    const engineOutcome = runMatch({
      seed: DEFAULT_DEMO_SEED,
      deckA: "smuggler",
      deckB: "dockwarden",
      sideSwapIndex: 0,
      botPolicy: "greedy-tempo",
      rulesVersion: c.rulesVersion,
      catalog,
      cardsOverride,
      recordReplay: true,
    });

    let state = createInteractiveSession({
      seed: DEFAULT_DEMO_SEED,
      deckA: "smuggler",
      deckB: "dockwarden",
      rulesVersion: c.rulesVersion,
      patch: c.patch,
      opponentBotPolicy: "greedy-tempo",
    });

    const cardMap = buildCardMap(state.cards);

    while (state.winnerSeat === null) {
      while (state.winnerSeat === null) {
        const actor = state.seats[0];
        const opponent = state.seats[1];
        const idx = chooseCardIndex({
          policy: "greedy-tempo",
          turnNumber: state.turnNumber,
          winCargo: state.winCargo,
          turnCap: state.turnCap,
          actorArchetype: actor.archetype,
          actorCoin: actor.coin,
          actorCargo: actor.cargo,
          opponentCoin: opponent.coin,
          opponentCargo: opponent.cargo,
          hand: actor.hand.map((id) => cardMap.get(id)!),
          enginesInPlay: actor.enginesInPlay.map((id) => cardMap.get(id)!),
          contrabandPlayedThisTurn: state.contrabandPlayedThisTurn,
          engineTriggersUsed: state.engineTriggersUsed,
        });
        if (idx < 0) break;
        const step = playCardFromHand(state, idx);
        assert.equal(step.ok, true, `${c.label}: ${step.error}`);
        state = step.state;
      }
      if (state.winnerSeat !== null) break;
      const adv = endHumanTurnAndResolveOpponent(state);
      assert.equal(adv.ok, true, `${c.label}: ${adv.error}`);
      state = adv.state;
    }

    assert.equal(state.winnerSeat, engineOutcome.winnerSeat, c.label);
    assert.equal(state.winnerArchetype, engineOutcome.winnerArchetype, c.label);
    assert.equal(state.turnNumber, engineOutcome.winTurn, c.label);
    assert.equal(state.seats[0].cargo, engineOutcome.finalScore.p1Cargo, c.label);
    assert.equal(state.seats[1].cargo, engineOutcome.finalScore.p2Cargo, c.label);
    assert.equal(state.seats[0].coin, engineOutcome.finalScore.p1Coin, c.label);
    assert.equal(state.seats[1].coin, engineOutcome.finalScore.p2Coin, c.label);
  }
});

test("play-adapter defaults patched mode to draw 1->0 (refund intact, bonus draw disabled) and supports alternate cap 3->1", () => {
  // Authoritative draw 1->0 default
  let drawSt = createInteractiveSession({ seed: 10001, rulesVersion: "patched" });
  const tlDraw = getInteractiveCardDefinition(drawSt, "tide_ledger");
  assert.equal(tlDraw.draw, 0);
  assert.equal(tlDraw.coinRefund, 2);
  assert.equal(tlDraw.triggersPerTurn, 3);

  const playById = (st: typeof drawSt, cardId: string) => {
    const idx = st.seats[0].hand.indexOf(cardId);
    assert.ok(idx >= 0, `Expected ${cardId} in hand`);
    const res = playCardFromHand(st, idx);
    assert.equal(res.ok, true, res.error);
    return res;
  };

  let r = playById(drawSt, "tide_ledger");
  r = playById(r.state, "bribe_dockmaster");
  // Bribe Dockmaster draws False Manifest (1 card), Tide Ledger refunds +2c with 0 bonus draw!
  assert.deepEqual(r.drawnCards.map((c) => c.id), ["false_manifest"]);
  assert.equal(r.state.seats[0].coin, 2);
  r = playById(r.state, "night_skiff");
  // Night Skiff triggers Tide Ledger #2/3 for +2c refund, 0 bonus draws; Hidden Cove stays on top of deck!
  assert.equal(r.drawnCards.length, 0);
  assert.equal(r.cappedEngines.length, 0);
  assert.equal(r.state.seats[0].coin, 2);
  assert.equal(r.state.seats[0].cargo, 4);
  assert.equal(r.state.seats[0].deck[r.state.seats[0].deck.length - 1], "hidden_cove");

  // Alternate cap 3->1 passed explicitly via options.patch
  let capSt = createInteractiveSession({
    seed: 10001,
    rulesVersion: "patched",
    patch: ALTERNATE_TIDE_LEDGER_CAP_PATCH,
  });
  let c1 = playById(capSt, "tide_ledger");
  let c2 = playById(c1.state, "bribe_dockmaster");
  let c3 = playById(c2.state, "night_skiff");
  assert.deepEqual(c3.cappedEngines, ["tide_ledger"]);
  assert.equal(c3.state.seats[0].coin, 0);
  assert.equal(getLegalPlays(c3.state).every((p) => !p.legal), true);
  assert.equal(playCardFromHand(c3.state, 0).ok, false);
});
