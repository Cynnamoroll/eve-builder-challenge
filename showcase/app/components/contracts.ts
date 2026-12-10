// Strictly read-only data types for the PlaytestForge public static showcase.
// Zero live agent, model, simulation, or mutation contracts.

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

export interface SeedSplitSpec {
  kind: "exploration" | "validation" | "retune_validation";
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

export interface SimulationSummary {
  runId: string;
  createdAt: string;
  rulesVersion: "baseline" | "patched";
  patchApplied: BalancePatch | null;
  split: SeedSplitSpec;
  botPolicies: [BotPolicyId, BotPolicyId];
  policyCaveat: string;
  overallP1WinRate: number;
  overallStalemateRate: number;
  archetypeWinRates: Record<ArchetypeId, BootstrapCI>;
  matchups: MatchupStats[];
  cardLift: CardLiftStat[];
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

export interface ValidationGateCheck {
  id: string;
  label: string;
  passed: boolean;
  observed: string;
  threshold: string;
}

export interface ValidationGateResult {
  passed: boolean;
  policy: {
    minArchetypeWinRate: number;
    maxArchetypeWinRate: number;
    minMatchupWinRate: number;
    maxMatchupWinRate: number;
    maxStalemateRate: number;
    maxStalemateIncrease: number;
  };
  checks: ValidationGateCheck[];
  summary: string;
  exportAllowed: boolean;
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
}

export interface RecordedReplayBundle {
  isRecordedReplay: true;
  bannerLabel: string;
  capturedAt: string;
  sourceProvenance: string;
  catalog: GameCatalog;
  exploration: SimulationSummary;
  deniedPatchDemo: {
    patch: BalancePatch;
    evaluation: PatchPolicyEvaluation;
  };
  failedGateDemo?: PairedValidationReport;
  approvedValidation: PairedValidationReport;
}

export interface CardArtEntry {
  title: string;
  archetype: ArchetypeId;
  kind: CardType;
  webp: string;
  jpg: string;
  webpBytes: number;
  jpgBytes: number;
  alt: string;
}

export interface ArtManifest {
  gameId: string;
  artDirection: string;
  provenance: {
    origin: string;
    thirdPartyAssets: boolean;
    copyrightedFranchiseArt: boolean;
    generatedDate: string;
  };
  arena: {
    aspectRatio: string;
    variants: Array<{
      path: string;
      width: number;
      height: number;
      format: string;
      bytes: number;
    }>;
  };
  cards: {
    aspectRatio: string;
    width: number;
    height: number;
    items: Record<string, CardArtEntry>;
  };
}

export interface DemoChapter {
  id?: string;
  title: string;
  startSec: number;
  endSec?: number;
  summary?: string;
}
