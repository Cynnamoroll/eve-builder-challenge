import assert from "node:assert/strict";
import test from "node:test";
import type { BalancePatch } from "../../shared/contracts.ts";
import { pairedBootstrapCI, runPairedValidation, runSimulationSummary } from "../simulate.ts";

test("pairedBootstrapCI brackets the sample mean and is deterministic", () => {
  const vals = [0, 0.5, 1, 1, 0.5, 0, 1, 0.5, 1, 1];
  const ci1 = pairedBootstrapCI(vals, 500, 12345);
  const ci2 = pairedBootstrapCI(vals, 500, 12345);
  assert.deepEqual(ci1, ci2);
  assert.ok(ci1.lower95 <= ci1.mean && ci1.mean <= ci1.upper95);
});

test("baseline exploration surfaces Smuggler dominance with Tide Ledger high lift and heuristic caveat", () => {
  const exp = runSimulationSummary({
    splitKind: "exploration",
    startSeed: 1,
    pairCount: 100,
    bootstrapResamples: 300,
  });
  assert.equal(exp.rulesVersion, "baseline");
  assert.deepEqual(exp.botPolicies, ["greedy-tempo", "engine-first"]);
  assert.match(exp.policyCaveat, /heuristic bots/i);
  assert.ok(exp.archetypeWinRates.smuggler.mean > 0.7, "Unpatched smuggler should clearly dominate");
  assert.ok(exp.featuredReplays.length >= 1);
  assert.ok(exp.cardLift[0]!.cardId === "tide_ledger" || exp.cardLift.slice(0, 3).some((c) => c.cardId === "tide_ledger"));
});

test("Tide Ledger cap misses one matchup on validation but passes retune; weak/over-nerf fail", () => {
  const goodPatch: BalancePatch = {
    patchId: "patch-tl-cap-1",
    title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
    rationale: "Stop multi-trigger loop.",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
  };

  const val = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 200,
    patch: goodPatch,
    bootstrapResamples: 400,
  });
  assert.deepEqual(val.gate.checks.filter(c => !c.passed).map(c => c.id), ["matchup_wr_smuggler_vs_merchant"]);
  assert.equal(val.gate.passed, false, val.gate.summary);
  assert.equal(val.gate.exportAllowed, false);
  assert.equal(val.split.reusedValidationSplit, false);
  // Merchant vs Dockwarden is untouched, so paired delta on identical seeds must be exactly 0.
  const mvd = val.matchupDeltas.find((m) => m.deckA === "merchant" && m.deckB === "dockwarden")!;
  assert.equal(mvd.delta, 0);
  // Smuggler paired delta must be strongly negative with CI strictly below 0.
  assert.ok(val.archetypeDeltas.smuggler.upper95 < 0);

  // Fresh retune split check
  const retune = runPairedValidation({
    splitKind: "retune_validation",
    startSeed: 20001,
    pairCount: 200,
    patch: goodPatch,
    bootstrapResamples: 400,
  });
  assert.equal(retune.gate.passed, true, retune.gate.summary);
  assert.equal(retune.split.reusedValidationSplit, false);

  // Reused validation split must be explicitly labeled.
  const reused = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 50,
    reusedValidationSplit: true,
    patch: goodPatch,
    bootstrapResamples: 200,
  });
  assert.equal(reused.split.reusedValidationSplit, true);
  assert.ok(reused.split.reusedWarning && reused.split.reusedWarning.length > 0);
  assert.match(reused.split.label, /NOT FRESH/i);

  // Valid-but-insufficient patch (coinRefund 2 -> 1) must FAIL gate.
  const insufficientPatch: BalancePatch = {
    patchId: "patch-insufficient",
    title: "Reduce Tide Ledger coinRefund (2 -> 1)",
    rationale: "Half measure",
    edits: [{ cardId: "tide_ledger", field: "coinRefund", from: 2, to: 1 }],
  };
  const failVal = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 100,
    patch: insufficientPatch,
    bootstrapResamples: 200,
  });
  assert.equal(failVal.gate.passed, false);
  assert.equal(failVal.gate.exportAllowed, false);

  // Valid-but-overnerf patch (coinRefund 2 -> 0) must FAIL gate.
  const overnerfPatch: BalancePatch = {
    patchId: "patch-overnerf",
    title: "Remove Tide Ledger coinRefund (2 -> 0)",
    rationale: "Too harsh",
    edits: [{ cardId: "tide_ledger", field: "coinRefund", from: 2, to: 0 }],
  };
  const overVal = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 100,
    patch: overnerfPatch,
    bootstrapResamples: 200,
  });
  assert.equal(overVal.gate.passed, false);
  assert.equal(overVal.gate.exportAllowed, false);
});
