import crypto from "node:crypto";
import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  DEFAULT_SPLITS,
  type BalancePatch,
  type ExportArtifacts,
  type PairedValidationReport,
  type PatchPolicyEvaluation,
  type SimulationSummary,
} from "../../shared/contracts";
import { evaluatePatchPolicy, formatPatchDiffPrompt } from "../lib/patch-policy";
import {
  loadGameCatalog,
  runExplorationSimulation,
  runPairedValidationSimulation,
} from "../lib/simulator-runner";
import { exportValidatedArtifacts } from "../lib/exporters";
import { readLabStore, recordExploration, recordRevision } from "../lib/lab-store";

const patchInputSchema = z.object({
  patchId: z.string().min(1).optional(),
  title: z.string().min(3),
  rationale: z.string().min(10),
  edits: z
    .array(
      z.object({
        cardId: z.string().min(1),
        field: z.string().min(1),
        from: z.number(),
        to: z.number(),
      }),
    )
    .min(1),
});

export default defineWorkflowTool({
  description:
    "Run a durable end-to-end PlaytestForge balance workflow: exploration simulation, hard policy check, durable human-in-the-loop approval pause via ctx.ask, paired baseline-vs-patched validation on a disjoint split, and gated print-and-play PDF + CSV export.",
  inputSchema: z.object({
    patch: patchInputSchema,
    explorationPairs: z.number().int().min(10).max(500).default(DEFAULT_SPLITS.exploration.pairCount),
    validationPairs: z.number().int().min(10).max(500).default(DEFAULT_SPLITS.validation.pairCount),
    validationStartSeed: z.number().int().min(1000).default(DEFAULT_SPLITS.validation.startSeed),
    splitKind: z.enum(["validation", "retune_validation"]).default("validation"),
  }),
  async execute({ patch, explorationPairs, validationPairs, validationStartSeed, splitKind }, ctx) {
    "use workflow";
    const normalizedPatch: BalancePatch = {
      patchId:
        patch.patchId ||
        `patch-${patch.edits[0].cardId}-${patch.edits[0].field}-${patch.edits[0].to}`,
      title: patch.title,
      rationale: patch.rationale,
      edits: patch.edits as BalancePatch["edits"],
    };

    // Step 1: Hard policy gate before asking human or running validation
    const policy = await checkPolicyStep(normalizedPatch);
    if (!policy.allowed) {
      await recordDeniedStep(normalizedPatch, policy.reason || "Policy denied patch.");
      return {
        status: "policy_denied" as const,
        reason: policy.reason,
        violations: policy.violations,
        exportBlocked: true,
      };
    }

    // Step 2: Run deterministic exploration split to ground approval prompt
    const exploration = await runExplorationStep(explorationPairs);

    // Step 3: Durable HITL confirmation pause
    const promptText = [
      formatPatchDiffPrompt(normalizedPatch, policy),
      "",
      `Exploration Smuggler win rate: ${(exploration.archetypeWinRates.smuggler.mean * 100).toFixed(1)}%`,
      `Merchant: ${(exploration.archetypeWinRates.merchant.mean * 100).toFixed(1)}% | Dockwarden: ${(exploration.archetypeWinRates.dockwarden.mean * 100).toFixed(1)}%`,
    ].join("\n");

    const answer = await ctx.ask({
      prompt: promptText,
      display: "confirmation",
      options: [
        { id: "approve", label: "Approve & Run Paired Validation", style: "primary" },
        { id: "deny", label: "Reject Patch" },
      ],
    });

    if (answer.status !== "answered" || answer.optionId !== "approve") {
      await recordUserDeniedStep(normalizedPatch);
      return {
        status: "user_denied" as const,
        exploration,
        patch: normalizedPatch,
        exportBlocked: true,
      };
    }

    // Step 4: Run paired baseline-vs-patched validation on disjoint split
    const validation = await runPairedValidationStep({
      patch: normalizedPatch,
      splitKind,
      startSeed: validationStartSeed,
      pairCount: validationPairs,
    });

    // Step 5: Gated export (PDF + CSV strictly blocked if gate fails)
    if (!validation.gate.passed || !validation.gate.exportAllowed) {
      await recordValidationStep(validation, null);
      return {
        status: "validated_failed" as const,
        exploration,
        validation,
        artifacts: null,
        exportBlocked: true,
      };
    }

    const artifacts = await exportArtifactsStep(validation);
    const completed: PairedValidationReport = { ...validation, artifacts };
    await recordValidationStep(completed, artifacts);

    return {
      status: "validated_passed" as const,
      exploration,
      validation: completed,
      artifacts,
      exportBlocked: false,
    };
  },
});

async function checkPolicyStep(patch: BalancePatch): Promise<PatchPolicyEvaluation> {
  "use step";
  const catalog = await loadGameCatalog();
  return evaluatePatchPolicy(patch, catalog);
}

async function recordDeniedStep(patch: BalancePatch, reason: string): Promise<void> {
  "use step";
  await recordRevision({
    revisionId: `denied-${crypto.randomBytes(3).toString("hex")}`,
    createdAt: new Date().toISOString(),
    patch,
    status: "policy_denied",
    denialReason: reason,
  });
}

async function recordUserDeniedStep(patch: BalancePatch): Promise<void> {
  "use step";
  await recordRevision({
    revisionId: `rejected-${crypto.randomBytes(3).toString("hex")}`,
    createdAt: new Date().toISOString(),
    patch,
    status: "user_denied",
    denialReason: "Designer rejected the proposed patch during HITL review.",
  });
}

async function runExplorationStep(pairCount: number): Promise<SimulationSummary> {
  "use step";
  const summary = await runExplorationSimulation({
    split: "exploration",
    startSeed: DEFAULT_SPLITS.exploration.startSeed,
    pairCount,
  });
  await recordExploration(summary);
  return summary;
}

async function runPairedValidationStep(args: {
  patch: BalancePatch;
  splitKind: "validation" | "retune_validation";
  startSeed: number;
  pairCount: number;
}): Promise<PairedValidationReport> {
  "use step";
  const store = await readLabStore();
  const reused = store.usedValidationSeeds.includes(args.startSeed);
  const report = await runPairedValidationSimulation({
    patch: args.patch,
    split: args.splitKind,
    startSeed: args.startSeed,
    pairCount: args.pairCount,
    reusedSplit: reused,
  });
  if (reused) {
    return {
      ...report,
      split: {
        ...report.split,
        reusedValidationSplit: true,
        reusedWarning:
          report.split.reusedWarning ||
          `Reused validation split (startSeed=${args.startSeed}, not fresh).`,
      },
    };
  }
  return report;
}

async function exportArtifactsStep(report: PairedValidationReport): Promise<ExportArtifacts> {
  "use step";
  const catalog = await loadGameCatalog();
  return exportValidatedArtifacts(report, catalog);
}

async function recordValidationStep(
  report: PairedValidationReport,
  artifacts: ExportArtifacts | null,
): Promise<void> {
  "use step";
  await recordRevision(
    {
      revisionId: `rev-${report.validationId || crypto.randomBytes(3).toString("hex")}`,
      createdAt: report.createdAt || new Date().toISOString(),
      patch: report.patch,
      status: report.gate.passed ? "validated_passed" : "validated_failed",
      validationReport: { ...report, artifacts },
    },
    report.split.startSeed,
  );
}
