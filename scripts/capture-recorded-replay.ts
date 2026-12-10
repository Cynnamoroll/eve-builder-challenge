import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { loadBaseCatalog } from "../game/catalog.ts";
import { exportValidationCsv } from "../game/export-csv.ts";
import { exportPrintAndPlayPdf } from "../game/export-pdf.ts";
import { evaluatePatchPolicy } from "../game/patch.ts";
import { runPairedValidation, runSimulationSummary } from "../game/simulate.ts";
import type { BalancePatch, RecordedReplayBundle, SimulationSummary } from "../shared/contracts.ts";

const FROZEN_CORE_FILES = [
  "cards.json",
  "engine.ts",
  "bots.ts",
  "simulate.ts",
  "patch.ts",
  "catalog.ts",
  "rng.ts",
] as const;

const EXPECTED_FROZEN_CORE_SHA256 =
  "68f0b747536ed4e6e3745e4dd521ef521ada1153bf7f87c2af5a996f772222b9";

async function computeFrozenCoreChecksums(root: string): Promise<{
  coreSha256: string;
  fileSha256: Record<string, string>;
}> {
  const combined = crypto.createHash("sha256");
  const fileSha256: Record<string, string> = {};
  for (const filename of FROZEN_CORE_FILES) {
    const buf = await fs.readFile(path.join(root, "game", filename));
    fileSha256[`game/${filename}`] = crypto.createHash("sha256").update(buf).digest("hex");
    combined.update(buf);
  }
  const coreSha256 = combined.digest("hex");
  if (coreSha256 !== EXPECTED_FROZEN_CORE_SHA256) {
    throw new Error(
      `Frozen v1.0.0 game core SHA-256 mismatch! Expected ${EXPECTED_FROZEN_CORE_SHA256}, got ${coreSha256}`,
    );
  }
  return { coreSha256, fileSha256 };
}

function sanitizeSummary(summary: SimulationSummary, capturedAt: string): SimulationSummary {
  return {
    ...summary,
    executionProvenance: {
      mode: "recorded_replay",
      executable: "node game/cli.ts (recorded snapshot)",
      durationMs: summary.executionProvenance.durationMs,
      recordedAt: capturedAt,
      replayNotice:
        "Recorded Replay Mode: captured from real deterministic Harbor Guild simulator runs against frozen core v1.0.0 (not a live LLM call).",
    },
  };
}

async function main(): Promise<void> {
  const root = process.cwd();
  const capturedAt = new Date().toISOString();
  const { coreSha256, fileSha256 } = await computeFrozenCoreChecksums(root);
  const catalog = loadBaseCatalog();

  // 1. Real Exploration Split (seeds 1..200, 200 paired seeds = 1,200 games)
  const rawExploration = runSimulationSummary({
    splitKind: "exploration",
    startSeed: 1,
    pairCount: 200,
    reusedValidationSplit: false,
    patch: null,
    catalog,
  });

  // 2. Real Policy Denial Demo (Case A: out-of-bounds edit: cost=0 & 3 cards)
  const deniedPatch: BalancePatch = {
    patchId: "denied-out-of-bounds-demo",
    title: "Out-of-Bounds Multi-Card Rewrite (Policy Denial Check)",
    rationale: "Demonstrates hard approval guardrail rejecting cost=0 and >2 unique cards.",
    edits: [
      { cardId: "tide_ledger", field: "cost", from: 2, to: 0 },
      { cardId: "bribe_dockmaster", field: "cargo", from: 1, to: 5 },
      { cardId: "night_skiff", field: "cost", from: 2, to: 1 },
    ],
  };
  const deniedEval = evaluatePatchPolicy(deniedPatch, catalog);

  // 3. Real Validation Gate Failure Demo (Case B: valid-but-insufficient patch on seeds 10001..10200)
  const failedPatch: BalancePatch = {
    patchId: "patch-tide-ledger-refund-1",
    title: "Reduce Tide Ledger Coin Refund (2 -> 1)",
    rationale:
      "First candidate edit reducing Tide Ledger Coin refund from +2 to +1 while keeping bonus trigger draw.",
    edits: [{ cardId: "tide_ledger", field: "coinRefund", from: 2, to: 1 }],
  };
  const rawFailedValidation = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 200,
    reusedValidationSplit: false,
    patch: failedPatch,
    catalog,
  });

  // 4. Real Passing Single-Number Retune on Fresh Disjoint Split (seeds 20001..20200)
  // NOTE: This evaluates tide_ledger.draw: 1 -> 0 (distinct from the alternate triggersPerTurn: 3 -> 1 regression patch documented in docs/balance-record.md).
  const passingPatch: BalancePatch = {
    patchId: "patch-tide-ledger-draw-0",
    title: "Remove Tide Ledger Trigger Draw (draw 1 -> 0)",
    rationale:
      "Tide Ledger holds the highest card-played win-rate lift and fuels self-refilling Contraband chains; removing its bonus trigger draw (draw 1 -> 0) preserves its +2 Coin engine identity while cutting runaway chains.",
    edits: [{ cardId: "tide_ledger", field: "draw", from: 1, to: 0 }],
  };
  const rawPassingValidation = runPairedValidation({
    splitKind: "retune_validation",
    startSeed: 20001,
    pairCount: 200,
    reusedValidationSplit: false,
    patch: passingPatch,
    catalog,
  });

  if (!rawPassingValidation.gate.passed) {
    throw new Error(`Current gate blocks regeneration of this historical edition. Archived files remain unchanged. ${rawPassingValidation.gate.summary}`);
  }

  // Generate sample print-and-play PDF and telemetry CSV for the validated draw 1->0 patch
  const sampleDir = path.join(root, "shared", "sample-exports");
  await fs.mkdir(sampleDir, { recursive: true });
  const pdfFilename = "harbor-guild-tide-ledger-draw-0.pdf";
  const csvFilename = "harbor-guild-tide-ledger-draw-0.csv";
  const [pdfBytes, csvText] = await Promise.all([
    exportPrintAndPlayPdf({ validationReport: rawPassingValidation, catalog }),
    Promise.resolve(exportValidationCsv(rawPassingValidation)),
  ]);
  await Promise.all([
    fs.writeFile(path.join(sampleDir, pdfFilename), pdfBytes),
    fs.writeFile(path.join(sampleDir, csvFilename), csvText, "utf8"),
  ]);

  const pdfSha256 = crypto.createHash("sha256").update(pdfBytes).digest("hex");
  const csvSha256 = crypto.createHash("sha256").update(csvText, "utf8").digest("hex");

  // Cross-check CSV contains exact patch id and smuggler patched win rate
  if (!csvText.includes("patch-tide-ledger-draw-0")) {
    throw new Error("CSV cross-check failed: missing patch-tide-ledger-draw-0");
  }
  if (!csvText.includes("0.47125") && !csvText.includes("47.1%")) {
    throw new Error("CSV cross-check failed: expected patched Smuggler WR 47.1% / 0.47125 not found");
  }

  const bundle: RecordedReplayBundle = {
    isRecordedReplay: true,
    bannerLabel:
      "Recorded Replay Mode — Verified Harbor Guild simulator snapshot (frozen core v1.0.0; not a live LLM call)",
    capturedAt,
    sourceProvenance:
      `Captured deterministically via scripts/capture-recorded-replay.ts against frozen Harbor Guild core v1.0.0 (SHA-256 ${coreSha256.slice(0, 12)}...; 200 paired seeds/matchup = 1,200 games per arm).`,
    checksums: {
      rulesVersion: catalog.rulesVersion,
      coreSha256,
      fileSha256,
      pdfSha256,
      csvSha256,
      // Archived shared/recorded-replay.json preserves its original immutable patchNote string verbatim;
      // new captures reference repo-local docs/balance-record.md rather than internal pre-release notes.
      patchNote:
        "Evaluates tide_ledger.draw: 1 -> 0 on Fresh Retune Split (seeds 20001-20200). Distinct from the alternate triggersPerTurn: 3 -> 1 regression patch documented in docs/balance-record.md; do not combine metrics or exports across different patches.",
    },
    catalog,
    exploration: sanitizeSummary(rawExploration, capturedAt),
    deniedPatchDemo: {
      patch: deniedPatch,
      evaluation: deniedEval,
    },
    failedGateDemo: {
      ...rawFailedValidation,
      baseline: sanitizeSummary(rawFailedValidation.baseline, capturedAt),
      patched: sanitizeSummary(rawFailedValidation.patched, capturedAt),
      artifacts: null,
    },
    approvedValidation: {
      ...rawPassingValidation,
      baseline: sanitizeSummary(rawPassingValidation.baseline, capturedAt),
      patched: sanitizeSummary(rawPassingValidation.patched, capturedAt),
      artifacts: {
        artifactId: "sample-tide-ledger-draw-0",
        pdfUrl: "/api/lab/artifacts/sample-tide-ledger-draw-0?format=pdf",
        pdfFilename,
        csvUrl: "/api/lab/artifacts/sample-tide-ledger-draw-0?format=csv",
        csvFilename,
        storage: "local_file",
        generatedAt: capturedAt,
        patchId: passingPatch.patchId,
      },
    },
  };

  // Sanity check: ensure no absolute local home paths leaked into the JSON snapshot
  const serialized = JSON.stringify(bundle, null, 2) + "\n";
  if (serialized.includes("/home/") || serialized.includes("/Users/")) {
    throw new Error("Sanitization check failed: local absolute path detected in recorded replay bundle.");
  }

  const outPath = path.join(root, "shared", "recorded-replay.json");
  await fs.writeFile(outPath, serialized, "utf8");

  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        rulesVersion: catalog.rulesVersion,
        coreSha256,
        pdfSha256,
        csvSha256,
        snapshotPath: "shared/recorded-replay.json",
        samplePdfPath: `shared/sample-exports/${pdfFilename}`,
        sampleCsvPath: `shared/sample-exports/${csvFilename}`,
        explorationSeeds1to200: {
          smuggler: rawExploration.archetypeWinRates.smuggler,
          merchant: rawExploration.archetypeWinRates.merchant,
          dockwarden: rawExploration.archetypeWinRates.dockwarden,
        },
        failedValidationSeeds10001to10200: {
          patch: failedPatch.patchId,
          smuggler: rawFailedValidation.patched.archetypeWinRates.smuggler,
          merchant: rawFailedValidation.patched.archetypeWinRates.merchant,
          dockwarden: rawFailedValidation.patched.archetypeWinRates.dockwarden,
          gatePassed: rawFailedValidation.gate.passed,
        },
        passingRetuneSeeds20001to20200: {
          patch: passingPatch.patchId,
          baselineSmuggler: rawPassingValidation.baseline.archetypeWinRates.smuggler,
          patchedSmuggler: rawPassingValidation.patched.archetypeWinRates.smuggler,
          patchedMerchant: rawPassingValidation.patched.archetypeWinRates.merchant,
          patchedDockwarden: rawPassingValidation.patched.archetypeWinRates.dockwarden,
          pairedDeltaSmuggler: rawPassingValidation.archetypeDeltas.smuggler,
          gatePassed: rawPassingValidation.gate.passed,
        },
        pdfBytes: pdfBytes.length,
        csvBytes: Buffer.byteLength(csvText, "utf8"),
      },
      null,
      2,
    ) + "\n",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
