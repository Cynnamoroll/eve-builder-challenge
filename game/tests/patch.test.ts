import assert from "node:assert/strict";
import test from "node:test";
import type { BalancePatch } from "../../shared/contracts.ts";
import { applyBalancePatch, evaluatePatchPolicy } from "../patch.ts";

test("valid single-number patch on Tide Ledger passes policy and updates rulesText", () => {
  const patch: BalancePatch = {
    patchId: "patch-tl-1",
    title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
    rationale: "Prevent multi-trigger Contraband loops.",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
  };
  const evalRes = evaluatePatchPolicy(patch);
  assert.equal(evalRes.allowed, true);
  assert.equal(evalRes.decision, "user-approval");
  assert.equal(evalRes.diffPreview.length, 1);

  const { cards } = applyBalancePatch(patch);
  const tideLedger = cards.find((c) => c.id === "tide_ledger")!;
  assert.equal(tideLedger.triggersPerTurn, 1);
  assert.match(tideLedger.rulesText, /once\/turn/i);
});

test("policy denies out-of-bounds values, 3-card edits, engine-only fields on actions, and wrong from", () => {
  const outOfBounds: BalancePatch = {
    patchId: "bad-bounds",
    title: "Cost 0",
    rationale: "Illegal cost",
    edits: [{ cardId: "tide_ledger", field: "cost", from: 2, to: 0 }],
  };
  const r1 = evaluatePatchPolicy(outOfBounds);
  assert.equal(r1.allowed, false);
  assert.equal(r1.decision, "denied");
  assert.throws(() => applyBalancePatch(outOfBounds));

  const tooManyCards: BalancePatch = {
    patchId: "bad-count",
    title: "3 cards",
    rationale: "Too broad",
    edits: [
      { cardId: "tide_ledger", field: "cost", from: 2, to: 3 },
      { cardId: "night_skiff", field: "cost", from: 2, to: 3 },
      { cardId: "fog_signal", field: "cost", from: 3, to: 4 },
    ],
  };
  const r2 = evaluatePatchPolicy(tooManyCards);
  assert.equal(r2.allowed, false);
  assert.match(r2.reason ?? "", /at most 2/i);

  const engineFieldOnAction: BalancePatch = {
    patchId: "bad-kind",
    title: "Action coinRefund",
    rationale: "Wrong card type",
    edits: [{ cardId: "night_skiff", field: "coinRefund", from: 0, to: 1 }],
  };
  assert.equal(evaluatePatchPolicy(engineFieldOnAction).allowed, false);

  const staleFrom: BalancePatch = {
    patchId: "bad-from",
    title: "Stale from",
    rationale: "Mismatch",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 2, to: 1 }],
  };
  assert.equal(evaluatePatchPolicy(staleFrom).allowed, false);
});
