import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  BUILTIN_STUDY_KEYS,
  applyApprovedEdit,
  assessEdit,
  inspectStudy,
  describeAvailableBuiltins,
} from "../lib/study-service.ts";

const studyEditSchema = z
  .object({
    id: z.string().min(1, "edit.id must be a non-empty tunable identifier."),
    from: z.number().finite("edit.from must be a finite number."),
    to: z.number().finite("edit.to must be a finite number."),
  })
  .strict();

const trialStudyEditInputSchema = z
  .object({
    scopeLabel: z.string().min(1).max(240).describe("Copy the exact scopeLabel from inspect_study: game, rules version, dataset and source."),
    studyKey: z
      .string()
      .min(1, "studyKey must be a non-empty study identifier.")
      .describe(
        `Registered study key to evaluate (for example: ${BUILTIN_STUDY_KEYS.join(", ")}). Arbitrary file paths and network URLs are rejected.`,
      ),
    expectedStudyDigest: z
      .string()
      .min(1, "expectedStudyDigest must be a non-empty study digest.")
      .describe("Exact studyDigest returned by inspect_study."),
    edit: studyEditSchema.describe(
      "Single tunable change with exact current baseline (from) and proposed target value (to).",
    ),
  })
  .strict();

export default defineTool({
  description: `Run a single user-approved trial edit against a balance study after verifying its exact study digest and tunable constraints. Only the framework approval gate authorizes each call, and no automatic live writes are performed.${describeAvailableBuiltins()}`,
  inputSchema: trialStudyEditInputSchema,
  approval: {
    request: async ({ toolInput }) => {
      const parsed = trialStudyEditInputSchema.safeParse(toolInput);
      if (!parsed.success) {
        return {
          type: "denied" as const,
          reason:
            parsed.error.issues.map((issue) => issue.message).join("; ") ||
            "Invalid trial_study_edit input.",
        };
      }
      const assessment = await assessEdit(parsed.data);
      if (!assessment.ok) {
        return {
          type: "denied" as const,
          reason: assessment.reason,
        };
      }
      if ((await inspectStudy(parsed.data.studyKey)).scopeLabel !== parsed.data.scopeLabel) {
        return { type: "denied" as const, reason: "Game, rules version or dataset label changed. Inspect the study again." };
      }
      return "user-approval" as const;
    },
    prompt: ({ input }) => {
      return [
        "Approve single balance-study trial edit?",
        `Study: ${input.studyKey}`,
        input.scopeLabel,
        `Study/Data Digest: ${input.expectedStudyDigest}`,
        `Edit: ${input.edit.id} (${input.edit.from} -> ${input.edit.to})`,
        BUILTIN_STUDY_KEYS.some(key => key === input.studyKey)
          ? "Run one matched simulator comparison. Do not change the game."
          : "Record an experiment proposal only. No simulator is registered; the effect is untested.",
      ].join("\n");
    },
  },
  async execute(input, ctx) {
    if ((await inspectStudy(input.studyKey)).scopeLabel !== input.scopeLabel) throw new Error("Study identity no longer matches approval.");
    return applyApprovedEdit(input, ctx.session.id);
  },
});
