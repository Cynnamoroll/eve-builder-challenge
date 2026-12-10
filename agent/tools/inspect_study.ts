import { defineTool } from "eve/tools";
import { z } from "zod";
import {
  BUILTIN_STUDY_KEYS,
  describeAvailableBuiltins,
  inspectStudy,
} from "../lib/study-service.ts";

const inspectStudyInputSchema = z
  .object({
    studyKey: z
      .string()
      .min(1, "studyKey must be a non-empty study identifier.")
      .describe(
        `Registered study key to inspect (for example: ${BUILTIN_STUDY_KEYS.join(", ")}). Arbitrary file paths and network URLs are rejected.`,
      ),
  })
  .strict();

export default defineTool({
  description: `Inspect a balance study by registered key and return its compact profile, metric, tunables, study digest, data provenance, and summary without raw rows.${describeAvailableBuiltins()}`,
  inputSchema: inspectStudyInputSchema,
  async execute(input) {
    return inspectStudy(input.studyKey);
  },
});
