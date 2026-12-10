// Shared contracts for PlaytestForge (Harbor Guild)
// Coordinates game/ simulator, agent/ eve workflow, app/ API routes, and app/components/ UI.

export type ArchetypeId = "smuggler" | "merchant" | "dockwarden";

export type BotPolicyId = "greedy-tempo" | "engine-first";

export type CardType = "engine" | "action";

export type EditableNumericField =
  | "cost"
  | "cargo"
  | "coinRefund"
  | "triggersPerTurn"
  | "comboBonus"
  | "draw"
  | "coinGain"
  | "taxCoin";

export interface NumericBound {
  min: number;
  max: number;
}

export const PATCH_POLICY_LIMITS = {
  maxCardsEdited: 2,
  maxTotalEdits: 4,
  fieldBounds: {
    cost: { min: 1, max: 5 },
    cargo: { min: 0, max: 4 },
    coinRefund: { min: 0, max: 2 },
    triggersPerTurn: { min: 1, max: 3 },
    comboBonus: { min: 0, max: 3 },
    draw: { min: 0, max: 2 },
    coinGain: { min: 0, max: 4 },
    taxCoin: { min: 0, max: 3 },
  } as Record<EditableNumericField, NumericBound>,
} as const;

export const DEFAULT_VALIDATION_GATE = {
  minArchetypeWinRate: 0.45,
  maxArchetypeWinRate: 0.55,
  minMatchupWinRate: 0.45,
  maxMatchupWinRate: 0.55,
  maxStalemateRate: 0.25,
  maxStalemateIncrease: 0.08,
} as const;

export const DEFAULT_SPLITS = {
  exploration: {
    kind: "exploration" as const,
    label: "Exploration Split (seeds 1-200)",
    startSeed: 1,
    pairCount: 200,
  },
  validation: {
    kind: "validation" as const,
    label: "Disjoint Validation Split (seeds 10001-10200)",
    startSeed: 10001,
    pairCount: 200,
  },
  retune: {
    kind: "retune_validation" as const,
    label: "Fresh Retune Split (seeds 20001-20200)",
    startSeed: 20001,
    pairCount: 200,
  },
} as const;

export const FILM_SECTION_ANCHORS = {
  replay: "harbor-replay",
  baseline: "audit-baseline",
  patchReview: "patch-review",
  validation: "validation-result",
  downloads: "download-sheet",
} as const;

export const BOT_POLICY_CAVEAT =
  "Measured strictly under deterministic heuristic bots (Greedy-Tempo and Engine-First) on seeded side-swapped pairs. Results diagnose bot-policy balance and do not prove the game is balanced for human meta-play.";

export interface CardDefinition {
  id: string;
  name: string;
  archetype: ArchetypeId;
  type: CardType;
  tags: string[];
  copies: number;
  cost: number;
  cargo: number;
  draw?: number;
  coinGain?: number;
  coinRefund?: number;
  triggersPerTurn?: number;
  comboBonus?: number;
  taxCoin?: number;
  rulesText: string;
  flavorText?: string;
}

export interface DeckDefinition {
  id: ArchetypeId;
  name: string;
  description: string;
  cardIds: string[];
}

export interface GameCatalog {
  gameId: "harbor-guild";
  title: "Harbor Guild";
  version: string;
  winCargo: number;
  turnCap: number;
  startingHandSize: number;
  p2StartingCoin: number;
  turnCoinGain: number;
  maxCoin: number;
  cards: CardDefinition[];
  decks: DeckDefinition[];
  editableBounds: Record<EditableNumericField, NumericBound>;
}

export interface CardFieldEdit {
  cardId: string;
  field: EditableNumericField;
  from: number;
  to: number;
}

export interface BalancePatch {
  patchId: string;
  title: string;
  rationale: string;
  edits: CardFieldEdit[];
}

export interface PatchPolicyEvaluation {
  allowed: boolean;
  decision: "user-approval" | "denied";
  reason?: string;
  violations: string[];
  touchedCardIds: string[];
  diffPreview: Array<{
    cardId: string;
    cardName: string;
    archetype: ArchetypeId;
    field: EditableNumericField;
    from: number;
    to: number;
  }>;
}

export interface PlayerSnapshot {
  seat: 1 | 2;
  archetype: ArchetypeId;
  botPolicy: BotPolicyId;
  coin: number;
  cargo: number;
  handCount: number;
  deckCount: number;
  discardCount: number;
  enginesInPlay: string[];
}

export interface ReplayEvent {
  seq: number;
  kind:
    | "turn_start"
    | "draw"
    | "play_card"
    | "engine_trigger"
    | "combo_bonus"
    | "tax"
    | "turn_end"
    | "win";
  seat: 1 | 2;
  cardId?: string;
  cardName?: string;
  sourceCardId?: string;
  sourceCardName?: string;
  coinDelta: number;
  cargoDelta: number;
  drawDelta: number;
  coinAfter: number;
  cargoAfter: number;
  note: string;
}

export interface ReplayTurn {
  turnNumber: number;
  activeSeat: 1 | 2;
  activeArchetype: ArchetypeId;
  startState: { p1: PlayerSnapshot; p2: PlayerSnapshot };
  events: ReplayEvent[];
  endState: { p1: PlayerSnapshot; p2: PlayerSnapshot };
}

export interface MatchReplayTrace {
  matchId: string;
  seed: number;
  sideSwapIndex: 0 | 1;
  rulesVersion: "baseline" | "patched";
  p1Archetype: ArchetypeId;
  p2Archetype: ArchetypeId;
  p1Bot: BotPolicyId;
  p2Bot: BotPolicyId;
  winnerSeat: 1 | 2;
  winnerArchetype: ArchetypeId;
  winReason: "cargo_goal" | "turn_cap_cargo" | "turn_cap_coin" | "turn_cap_tiebreak";
  winTurn: number;
  finalScore: { p1Cargo: number; p2Cargo: number; p1Coin: number; p2Coin: number };
  highlightSummary: string;
  turns: ReplayTurn[];
}

export type SplitKind = "exploration" | "validation" | "retune_validation";

export interface SeedSplitSpec {
  kind: SplitKind;
  label: string;
  startSeed: number;
  pairCount: number;
  reusedValidationSplit: boolean;
  reusedWarning?: string;
}

export interface BootstrapCI {
  mean: number;
  lower95: number;
  upper95: number;
  resamples: number;
}

export interface MatchupStats {
  deckA: ArchetypeId;
  deckB: ArchetypeId;
  pairCount: number;
  totalGames: number;
  deckAWinRate: number;
  deckAWinRateCI: BootstrapCI;
  p1WinRate: number;
  medianWinTurn: number;
  p90WinTurn: number;
  stalemateRate: number;
}

export interface CardLiftStat {
  cardId: string;
  cardName: string;
  archetype: ArchetypeId;
  gamesPlayedIn: number;
  winRateWhenPlayed: number;
  winRateWhenNotPlayed: number;
  winRateLift: number;
  avgTurnPlayed: number;
}

export interface CoPlayPairStat {
  cardAId: string;
  cardAName: string;
  cardBId: string;
  cardBName: string;
  archetype: ArchetypeId;
  sameTurnCount: number;
  winRateWhenCoPlayed: number;
}

export interface ExecutionProvenance {
  mode: "local_simulator" | "vercel_sandbox" | "recorded_replay";
  executable: string;
  durationMs: number;
  recordedAt?: string;
  replayNotice?: string;
}

export interface SimulationSummary {
  runId: string;
  createdAt: string;
  rulesVersion: "baseline" | "patched";
  patchApplied: BalancePatch | null;
  split: SeedSplitSpec;
  botPolicies: [BotPolicyId, BotPolicyId];
  policyCaveat: string;
  executionProvenance: ExecutionProvenance;
  overallP1WinRate: number;
  overallStalemateRate: number;
  archetypeWinRates: Record<ArchetypeId, BootstrapCI>;
  matchups: MatchupStats[];
  cardLift: CardLiftStat[];
  topCoPlayPairs: CoPlayPairStat[];
  featuredReplays: MatchReplayTrace[];
}

export interface PairedMatchupDelta {
  deckA: ArchetypeId;
  deckB: ArchetypeId;
  baselineWinRate: number;
  patchedWinRate: number;
  delta: number;
  deltaCI: BootstrapCI;
  baselineStalemateRate: number;
  patchedStalemateRate: number;
  baselineMedianTurn: number;
  patchedMedianTurn: number;
}

export interface ValidationGatePolicy {
  minArchetypeWinRate: number;
  maxArchetypeWinRate: number;
  minMatchupWinRate: number;
  maxMatchupWinRate: number;
  maxStalemateRate: number;
  maxStalemateIncrease: number;
}

export interface ValidationGateCheck {
  id: string;
  label: string;
  passed: boolean;
  observed: string;
  threshold: string;
}

export interface ValidationGateResult {
  passed: boolean;
  policy: ValidationGatePolicy;
  checks: ValidationGateCheck[];
  summary: string;
  exportAllowed: boolean;
}

export interface ExportArtifacts {
  artifactId: string;
  pdfUrl: string;
  pdfFilename: string;
  csvUrl: string;
  csvFilename: string;
  storage: "vercel_blob" | "local_file";
  generatedAt: string;
  patchId: string;
}

export interface PairedValidationReport {
  validationId: string;
  createdAt: string;
  split: SeedSplitSpec;
  patch: BalancePatch;
  baseline: SimulationSummary;
  patched: SimulationSummary;
  archetypeDeltas: Record<ArchetypeId, BootstrapCI>;
  matchupDeltas: PairedMatchupDelta[];
  gate: ValidationGateResult;
  artifacts: ExportArtifacts | null;
}

export interface PatchRevisionRecord {
  revisionId: string;
  createdAt: string;
  patch: BalancePatch;
  status: "policy_denied" | "awaiting_approval" | "user_denied" | "validated_passed" | "validated_failed";
  denialReason?: string;
  validationReport?: PairedValidationReport;
}

export interface LabRuntimeStatus {
  gameReady: boolean;
  gameError?: string;
  authRequired: boolean;
  authenticated: boolean;
  liveAgentAvailable: boolean;
  liveModelLabel: string;
  liveAgentReason?: string;
  sandboxMode: "vercel_sandbox" | "host_sandbox";
  blobConfigured: boolean;
  recordedReplayAvailable: boolean;
}

export interface LabStateResponse {
  status: LabRuntimeStatus;
  catalog: GameCatalog | null;
  latestExploration: SimulationSummary | null;
  revisions: PatchRevisionRecord[];
  usedValidationSeeds: number[];
}

export interface PendingApprovalCardData {
  interactionId: string;
  toolName: string;
  prompt: string;
  patch: BalancePatch | null;
  diffPreview: PatchPolicyEvaluation["diffPreview"];
  options: Array<{ id: string; label: string; style?: string }>;
}

export interface RecordedReplayChecksums {
  rulesVersion: string;
  coreSha256: string;
  fileSha256: Record<string, string>;
  pdfSha256: string;
  csvSha256: string;
  patchNote: string;
}

export interface RecordedReplayBundle {
  isRecordedReplay: true;
  bannerLabel: string;
  capturedAt: string;
  sourceProvenance: string;
  checksums?: RecordedReplayChecksums;
  catalog: GameCatalog;
  exploration: SimulationSummary;
  deniedPatchDemo: {
    patch: BalancePatch;
    evaluation: PatchPolicyEvaluation;
  };
  approvedValidation: PairedValidationReport;
  failedGateDemo?: PairedValidationReport;
}
