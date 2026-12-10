import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { toolResultFrom } from "eve/tools";
import type {
  BalancePatch,
  PairedValidationReport,
  SimulationSummary,
} from "../../shared/contracts";
import { sessionLabState } from "../lib/state";
import proposePatch from "../tools/propose_patch";

export default defineHook({
  events: {
    "call.settled"(event, ctx) {
      const observed = call(ctx.view, event.data.callId);
      if (!observed || observed.state !== "completed") return;

      const patchResult = toolResultFrom(observed, proposePatch);
      if (patchResult) {
        sessionLabState.update((prev) => ({
          ...prev,
          approvedPatch: patchResult.output.patch,
        }));
        return;
      }

      if (observed.name === "run_exploration" && observed.output) {
        const summary = observed.output as unknown as SimulationSummary;
        sessionLabState.update((prev) => ({
          ...prev,
          latestExploration: summary,
        }));
        return;
      }

      if (observed.name === "validate_and_export" && observed.output) {
        const validation = observed.output as unknown as PairedValidationReport;
        if (validation.split?.startSeed !== undefined) {
          sessionLabState.update((prev) => {
            const seeds = new Set(prev.usedValidationStartSeeds);
            seeds.add(validation.split.startSeed);
            return {
              ...prev,
              lastValidation: validation,
              usedValidationStartSeeds: Array.from(seeds),
            };
          });
        }
        return;
      }

      if (observed.name === "balance_run" && observed.output) {
        const out = observed.output as unknown as {
          exploration?: SimulationSummary;
          validation?: PairedValidationReport;
          patch?: BalancePatch;
        };
        sessionLabState.update((prev) => {
          const next = { ...prev };
          if (out.exploration) {
            next.latestExploration = out.exploration;
          }
          if (out.patch) {
            next.approvedPatch = out.patch;
          }
          if (out.validation) {
            next.lastValidation = out.validation;
            const seeds = new Set(prev.usedValidationStartSeeds);
            seeds.add(out.validation.split.startSeed);
            next.usedValidationStartSeeds = Array.from(seeds);
          }
          return next;
        });
      }
    },
  },
});
