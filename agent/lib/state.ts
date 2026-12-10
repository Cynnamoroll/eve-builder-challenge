import { defineState } from "eve/context";
import type {
  BalancePatch,
  PairedValidationReport,
  PatchRevisionRecord,
  SimulationSummary,
} from "../../shared/contracts";

export interface SessionLabMemory {
  latestExploration: SimulationSummary | null;
  approvedPatch: BalancePatch | null;
  revisions: PatchRevisionRecord[];
  usedValidationStartSeeds: number[];
  lastValidation: PairedValidationReport | null;
}

export const sessionLabState = defineState<SessionLabMemory>(
  "playtestforge.sessionLabState",
  () => ({
    latestExploration: null,
    approvedPatch: null,
    revisions: [],
    usedValidationStartSeeds: [],
    lastValidation: null,
  }),
);
