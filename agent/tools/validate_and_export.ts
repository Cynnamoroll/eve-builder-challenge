import crypto from "node:crypto";
import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  DEFAULT_SPLITS,
  type BalancePatch,
  type ExportArtifacts,
  type PairedValidationReport,
} from "../../shared/contracts";
import { evaluatePatchPolicy } from "../lib/patch-policy";
import { loadGameCatalog, runPairedValidationSimulation } from "../lib/simulator-runner";
import { exportValidatedArtifacts } from "../lib/exporters";
import { readLabStore, recordRevision } from "../lib/lab-store";
import { hasApprovedEdit } from "../lib/approved-edit";

const patchSchema = z.object({
  patchId: z.string().min(1),
  title: z.string().min(3),
  rationale: z.string().min(5),
  edits: z
    .array(
      z.object({
        cardId: z.string().min(1),
        field: z.enum([
          "cost",
          "cargo",
          "coinRefund",
          "triggersPerTurn",
          "comboBonus",
          "draw",
          "coinGain",
          "taxCoin",
        ]),
        from: z.number().int(),
        to: z.number().int(),
      }),
    )
    .min(1),
});

export default defineWorkflowTool({
  description:
    "Run paired baseline-vs-patched validation on a disjoint seed split (identical seeds, side swaps, decks, and bots). Enforces retune split discipline and conditionally generates print-and-play PDF + CSV exports ONLY when the validation gate passes.",
  inputSchema: z.object({
    patch: patchSchema,
    splitKind: z.enum(["validation", "retune_validation"]).default("validation"),
    startSeed: z.number().int().min(1000).optional(),
    pairCount: z.number().int().min(10).max(500).default(DEFAULT_SPLITS.validation.pairCount),
    allowReuseSplit: z.boolean().default(false),
  }),
  approval: async ({session, toolInput}) =>
    toolInput?.patch && await hasApprovedEdit(session.id, toolInput.patch)
      ? "not-applicable"
      : {type:"denied", reason:"This exact numeric patch must first be approved through propose_patch in this session."},
  async execute({ patch, splitKind, startSeed, pairCount, allowReuseSplit }) {
    "use workflow";
    const resolvedStartSeed =
      startSeed ??
      (splitKind === "retune_validation"
        ? DEFAULT_SPLITS.retune.startSeed
        : DEFAULT_SPLITS.validation.startSeed);

    const validation = await runPairedValidationStep({
      patch,
      splitKind,
      startSeed: resolvedStartSeed,
      pairCount,
      allowReuseSplit,
    });

    if (!validation.gate.passed || !validation.gate.exportAllowed) {
      await persistRevisionStep(validation, null);
      return {
        ...validation,
        exportBlocked: true,
        exportBlockedReason:
          "Validation gate failed under heuristic bot policies. Print-and-play PDF and CSV export blocked; retune on a fresh disjoint split (e.g. seeds 20001-20200).",
      };
    }

    const artifacts = await exportArtifactsStep(validation);
    const completed: PairedValidationReport = {
      ...validation,
      artifacts,
    };
    await persistRevisionStep(completed, artifacts);
    return {
      ...completed,
      exportBlocked: false,
    };
  },
  toModelOutput(output) {
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
    const spp = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}pp`;
    const archLines = (["smuggler", "merchant", "dockwarden"] as const).map((a) => {
      const b = output.baseline.archetypeWinRates[a].mean;
      const p = output.patched.archetypeWinRates[a].mean;
      const d = output.archetypeDeltas[a];
      return `- ${a}: ${pct(b)} -> ${pct(p)} (delta ${spp(d.mean)}, 95% CI [${spp(d.lower95)}, ${spp(d.upper95)}])`;
    });
    const failedChecks = output.gate.checks
      .filter((c) => !c.passed)
      .map((c) => `- FAIL ${c.label}: observed ${c.observed}, threshold ${c.threshold}`);
    return {
      type: "text" as const,
      value: [
        `Paired Validation ${output.validationId} | Split: ${output.split.label}${output.split.reusedValidationSplit ? " [REUSED VALIDATION SPLIT - NOT FRESH]" : ""}`,
        `Patch: ${output.patch.title} (${output.patch.edits.map((e) => `${e.cardId}.${e.field}: ${e.from}->${e.to}`).join(", ")})`,
        `Gate: ${output.gate.passed ? "PASSED" : "FAILED"} — ${output.gate.summary}`,
        "Archetype Paired Deltas:",
        ...archLines,
        ...(failedChecks.length > 0 ? ["Failed Checks:", ...failedChecks] : ["All diagnostic checks passed."]),
        output.artifacts
          ? `Exports Generated: PDF=${output.artifacts.pdfUrl} | CSV=${output.artifacts.csvUrl}`
          : "Exports: BLOCKED (validation gate failed).",
        `Caveat: ${output.patched.policyCaveat}`,
      ].join("\n"),
    };
  },
});

async function runPairedValidationStep(args: {
  patch: BalancePatch;
  splitKind: "validation" | "retune_validation";
  startSeed: number;
  pairCount: number;
  allowReuseSplit: boolean;
}): Promise<PairedValidationReport> {
  "use step";
  const [catalog, store] = await Promise.all([loadGameCatalog(), readLabStore()]);
  const policy = evaluatePatchPolicy(args.patch, catalog);
  if (!policy.allowed) {
    throw new Error(`Cannot validate out-of-bounds patch: ${policy.reason}`);
  }

  const alreadyUsed = store.usedValidationSeeds.includes(args.startSeed);

  const report = await runPairedValidationSimulation({
    patch: args.patch,
    split: args.splitKind,
    startSeed: args.startSeed,
    pairCount: args.pairCount,
    reusedSplit: alreadyUsed,
  });

  if (alreadyUsed) {
    return {
      ...report,
      split: {
        ...report.split,
        reusedValidationSplit: true,
        reusedWarning:
          report.split.reusedWarning ||
          `Reused validation split (startSeed=${args.startSeed}, not fresh). Use seeds 20001-20200 for an independent retune check.`,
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

async function persistRevisionStep(
  report: PairedValidationReport,
  artifacts: ExportArtifacts | null,
): Promise<void> {
  "use step";
  const fullReport: PairedValidationReport = { ...report, artifacts };
  await recordRevision(
    {
      revisionId: `rev-${report.validationId || crypto.randomBytes(3).toString("hex")}`,
      createdAt: report.createdAt || new Date().toISOString(),
      patch: report.patch,
      status: report.gate.passed ? "validated_passed" : "validated_failed",
      validationReport: fullReport,
    },
    report.split.startSeed,
  );
}
