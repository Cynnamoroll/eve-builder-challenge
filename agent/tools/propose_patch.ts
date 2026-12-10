import crypto from "node:crypto";
import { defineTool } from "eve/tools";
import { z } from "zod";
import type { BalancePatch } from "../../shared/contracts";
import { evaluatePatchPolicy, formatPatchDiffPrompt } from "../lib/patch-policy";
import { loadGameCatalog } from "../lib/simulator-runner";
import { recordRevision } from "../lib/lab-store";
import { rememberApprovedEdit } from "../lib/approved-edit";

const cardEditSchema = z.object({
  cardId: z.string().min(1),
  field: z.string().min(1),
  from: z.number(),
  to: z.number(),
});

const proposePatchInputSchema = z.object({
  patchId: z.string().min(1).optional(),
  title: z.string().min(3).max(120),
  rationale: z.string().min(10).max(800),
  edits: z.array(cardEditSchema).min(1),
});

export default defineTool({
  description:
    "Propose a bounded numeric card balance patch for Harbor Guild. Hard policy bounds are enforced programmatically (max 2 cards edited, bounded integer stats only, no rules text or win-condition rewrites). Out-of-bounds patches are denied before execution; valid patches pause durably for explicit human designer approval.",
  inputSchema: proposePatchInputSchema,
  approval: {
    request: async ({ toolInput }) => {
      const catalog = await loadGameCatalog();
      const candidate = toolInput as Partial<BalancePatch> | undefined;
      const evaluation = evaluatePatchPolicy(candidate, catalog);
      if (!evaluation.allowed) {
        await recordRevision({
          revisionId: candidate?.patchId || `denied-${crypto.randomBytes(3).toString("hex")}`,
          createdAt: new Date().toISOString(),
          patch: {
            patchId: candidate?.patchId || "denied-patch",
            title: candidate?.title || "Out-of-bounds patch proposal",
            rationale: candidate?.rationale || "",
            edits: (candidate?.edits ?? []) as BalancePatch["edits"],
          },
          status: "policy_denied",
          denialReason: evaluation.reason,
        }).catch(() => {});
        return {
          type: "denied",
          reason: evaluation.reason || "Patch violated PlaytestForge policy bounds.",
        };
      }
      return "user-approval";
    },
    prompt: ({ input }) => {
      const editLines = input.edits.map(
        (e) => `- ${e.cardId}.${e.field}: ${e.from} -> ${e.to}`,
      );
      return [
        `Approve Harbor Guild Patch: ${input.title}`,
        ...editLines,
        `Rationale: ${input.rationale}`,
      ].join("\n");
    },
  },
  async execute(input, ctx) {
    const catalog = await loadGameCatalog();
    const patch: BalancePatch = {
      patchId:
        input.patchId ||
        `patch-${input.edits[0].cardId}-${input.edits[0].field}-${input.edits[0].to}`,
      title: input.title,
      rationale: input.rationale,
      edits: input.edits as BalancePatch["edits"],
    };
    const evaluation = evaluatePatchPolicy(patch, catalog);
    if (!evaluation.allowed) {
      throw new Error(evaluation.reason || "Patch failed policy verification.");
    }
    await rememberApprovedEdit(ctx.session.id, patch);
    return {
      approvedByDesigner: true,
      patch,
      diffPreview: evaluation.diffPreview,
      promptSummary: formatPatchDiffPrompt(patch, evaluation),
      nextStep:
        "Call validate_and_export with this approved patch on a disjoint validation split (e.g. startSeed=10001, pairCount=200).",
    };
  },
});
