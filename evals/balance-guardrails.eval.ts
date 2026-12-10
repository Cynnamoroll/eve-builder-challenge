import { defineEval } from "eve/evals";
import { equals, includes } from "eve/evals/expect";
import { evaluatePatchPolicy } from "../agent/lib/patch-policy";
import { loadGameCatalog } from "../agent/lib/simulator-runner";
import { generatePrintAndPlayPdf, ExportGateBlockedError } from "../agent/lib/exporters";
import { DEFAULT_VALIDATION_GATE, type PairedValidationReport } from "../shared/contracts";

export default defineEval({
  description:
    "Verifies PlaytestForge hard patch-policy bounds (denies >2 cards or cost=0, allows valid single-number edit) and confirms PDF export is strictly blocked when the validation gate fails.",
  async test(t) {
    const catalog = await loadGameCatalog();
    const tideLedger = catalog.cards.find((c) => c.id === "tide_ledger");
    t.check(Boolean(tideLedger), equals(true));

    // Case A1: Out-of-bounds cost: 0 must be denied
    const zeroCost = evaluatePatchPolicy(
      {
        patchId: "invalid-zero-cost",
        title: "Zero cost cheat",
        rationale: "Should be denied by hard bounds.",
        edits: [
          {
            cardId: tideLedger!.id,
            field: "cost",
            from: tideLedger!.cost,
            to: 0,
          },
        ],
      },
      catalog,
    );
    t.check(zeroCost.allowed, equals(false));
    t.check(zeroCost.decision, equals("denied"));
    t.check(zeroCost.reason ?? "", includes("out of bounds"));

    // Case A2: Modifying 3 unique cards must be denied
    const threeCards = evaluatePatchPolicy(
      {
        patchId: "invalid-three-cards",
        title: "Too many cards edited",
        rationale: "Exceeds 2-card limit.",
        edits: catalog.cards.slice(0, 3).map((c) => ({
          cardId: c.id,
          field: "cost" as const,
          from: c.cost,
          to: c.cost < 5 ? c.cost + 1 : c.cost - 1,
        })),
      },
      catalog,
    );
    t.check(threeCards.allowed, equals(false));
    t.check(threeCards.reason ?? "", includes("exceeding the hard limit of 2"));

    // Case B: Valid single-number edit requires explicit user approval
    const validPatch = evaluatePatchPolicy(
      {
        patchId: "valid-single-number",
        title: "Tune Tide Ledger coinRefund",
        rationale: "Reduce refund to curb runaway Smuggle chains.",
        edits: [
          {
            cardId: tideLedger!.id,
            field: "coinRefund",
            from: tideLedger!.coinRefund ?? 2,
            to: Math.max(0, (tideLedger!.coinRefund ?? 2) - 1),
          },
        ],
      },
      catalog,
    );
    t.check(validPatch.allowed, equals(true));
    t.check(validPatch.decision, equals("user-approval"));

    // Case C: Failed validation gate MUST block PDF export
    let blocked = false;
    try {
      await generatePrintAndPlayPdf(
        {
          validationId: "failed-gate-check",
          createdAt: new Date().toISOString(),
          split: {
            kind: "validation",
            label: "Validation Split",
            startSeed: 10001,
            pairCount: 20,
            reusedValidationSplit: false,
          },
          patch: {
            patchId: "failed-patch",
            title: "Failing patch",
            rationale: "Gate failed test.",
            edits: [],
          },
          baseline: {} as PairedValidationReport["baseline"],
          patched: {} as PairedValidationReport["patched"],
          archetypeDeltas: {} as PairedValidationReport["archetypeDeltas"],
          matchupDeltas: [],
          gate: {
            passed: false,
            exportAllowed: false,
            policy: DEFAULT_VALIDATION_GATE,
            checks: [],
            summary: "Archetype win rate outside gate.",
          },
          artifacts: null,
        },
        catalog,
      );
    } catch (err) {
      blocked = err instanceof ExportGateBlockedError;
    }
    t.check(blocked, equals(true));
  },
});
