export * from "../shared/contracts.ts";
export {
  ALL_ARCHETYPES,
  MATCHUP_PAIRS,
  buildCardMap,
  formatCardRulesText,
  getDeckMap,
  loadBaseCatalog,
} from "./catalog.ts";
export { createRng, hashSeed, type SeededRng } from "./rng.ts";
export { chooseCardIndex, engineMatchesAction, isComboMet, type BotContext } from "./bots.ts";
export { runMatch, type InternalMatchOutcome, type RunMatchInput } from "./engine.ts";
export { applyBalancePatch, evaluatePatchPolicy } from "./patch.ts";
export {
  botPolicyForSeed,
  pairedBootstrapCI,
  runPairedValidation,
  runSimulationSummary,
  type SimulateOptions,
  type ValidateOptions,
} from "./simulate.ts";
export { exportSimulationCsv, exportValidationCsv } from "./export-csv.ts";
export { exportPrintAndPlayPdf, type ExportPdfOptions } from "./export-pdf.ts";
export {
  ALTERNATE_TIDE_LEDGER_CAP_PATCH,
  CANONICAL_TIDE_LEDGER_DRAW_PATCH,
  CANONICAL_TIDE_LEDGER_PATCH,
  DEFAULT_DEMO_SEED,
  createInteractiveSession,
  endHumanTurnAndResolveOpponent,
  getInteractiveCardDefinition,
  getLegalPlays,
  playCardFromHand,
  type CreateInteractiveSessionOptions,
  type DrawnCardInfo,
  type InteractivePlayState,
  type InteractiveSeatState,
  type LegalCardPlay,
  type PlayStepResult,
  type TurnAdvanceResult,
} from "./play-adapter.ts";
