import assert from "node:assert/strict";
import test from "node:test";
import { PATCH_POLICY_LIMITS } from "../../shared/contracts.ts";
import { loadBaseCatalog } from "../catalog.ts";
import { runMatch } from "../engine.ts";

test("catalog has 18 unique original cards, 3 12-card decks, and stats inside policy bounds", () => {
  const catalog = loadBaseCatalog();
  assert.equal(catalog.gameId, "harbor-guild");
  assert.equal(catalog.winCargo, 12);
  assert.equal(catalog.turnCap, 12);
  assert.equal(catalog.cards.length, 18);
  assert.equal(catalog.decks.length, 3);

  const ids = new Set(catalog.cards.map((c) => c.id));
  assert.equal(ids.size, 18);

  for (const deck of catalog.decks) {
    assert.equal(deck.cardIds.length, 12);
    const counts = new Map<string, number>();
    for (const id of deck.cardIds) {
      assert.ok(ids.has(id), `Deck ${deck.id} references unknown card ${id}`);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    assert.equal(counts.size, 6, `Deck ${deck.id} must have 6 unique cards`);
    for (const [id, count] of counts.entries()) {
      assert.equal(count, 2, `Deck ${deck.id} card ${id} must have 2 copies`);
    }
  }

  for (const card of catalog.cards) {
    const b = PATCH_POLICY_LIMITS.fieldBounds;
    assert.ok(card.cost >= b.cost.min && card.cost <= b.cost.max, `${card.id}.cost out of bounds`);
    assert.ok(card.cargo >= b.cargo.min && card.cargo <= b.cargo.max, `${card.id}.cargo out of bounds`);
    if (card.coinRefund !== undefined) {
      assert.ok(card.coinRefund >= b.coinRefund.min && card.coinRefund <= b.coinRefund.max);
    }
    if (card.triggersPerTurn !== undefined) {
      assert.ok(card.triggersPerTurn >= b.triggersPerTurn.min && card.triggersPerTurn <= b.triggersPerTurn.max);
    }
  }
});

test("match engine is strictly deterministic and respects side-swap seats", () => {
  const a = runMatch({
    seed: 17,
    deckA: "smuggler",
    deckB: "merchant",
    sideSwapIndex: 0,
    botPolicy: "engine-first",
    rulesVersion: "baseline",
    recordReplay: true,
  });
  const b = runMatch({
    seed: 17,
    deckA: "smuggler",
    deckB: "merchant",
    sideSwapIndex: 0,
    botPolicy: "engine-first",
    rulesVersion: "baseline",
    recordReplay: true,
  });
  assert.deepEqual(a.replay, b.replay);

  const swapped = runMatch({
    seed: 17,
    deckA: "smuggler",
    deckB: "merchant",
    sideSwapIndex: 1,
    botPolicy: "engine-first",
    rulesVersion: "baseline",
    recordReplay: true,
  });
  assert.equal(a.p1Archetype, "smuggler");
  assert.equal(a.p2Archetype, "merchant");
  assert.equal(swapped.p1Archetype, "merchant");
  assert.equal(swapped.p2Archetype, "smuggler");
});

test("replay events obey resource arithmetic, engine uniqueness, and terminal win legality", () => {
  const catalog = loadBaseCatalog();

  for (let seed = 1; seed <= 12; seed += 1) {
    const out = runMatch({
      seed,
      deckA: "smuggler",
      deckB: "dockwarden",
      sideSwapIndex: (seed % 2) as 0 | 1,
      botPolicy: seed % 2 === 0 ? "engine-first" : "greedy-tempo",
      rulesVersion: "baseline",
      catalog,
      recordReplay: true,
    });
    const replay = out.replay!;
    assert.ok(replay.turns.length > 0);

    for (const turn of replay.turns) {
      const p1Start = turn.startState.p1;
      const p2Start = turn.startState.p2;
      const p1End = turn.endState.p1;
      const p2End = turn.endState.p2;

      assert.ok(p1End.cargo >= p1Start.cargo, "Cargo must never decrease");
      assert.ok(p2End.cargo >= p2Start.cargo, "Cargo must never decrease");
      assert.ok(p1End.coin >= 0 && p1End.coin <= catalog.maxCoin);
      assert.ok(p2End.coin >= 0 && p2End.coin <= catalog.maxCoin);

      // Unique engines invariant.
      assert.equal(new Set(p1End.enginesInPlay).size, p1End.enginesInPlay.length);
      assert.equal(new Set(p2End.enginesInPlay).size, p2End.enginesInPlay.length);

      for (const ev of turn.events) {
        assert.ok(ev.coinAfter >= 0 && ev.coinAfter <= catalog.maxCoin);
        assert.ok(ev.cargoAfter >= 0);
      }
    }

    if (replay.winReason === "cargo_goal") {
      const winCargo =
        replay.winnerSeat === 1 ? replay.finalScore.p1Cargo : replay.finalScore.p2Cargo;
      assert.ok(winCargo >= catalog.winCargo);
    }
  }
});
