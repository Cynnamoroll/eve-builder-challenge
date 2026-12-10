/**
 * Clean-room, secret-free, non-destructive reproduction & verification script
 * for the PlaytestForge balancing record (Harbor Guild v1.0.0 + Trial Race + Arena Duel + Cinder Run + Bastion Skirmish).
 *
 * Usage:
 *   node scripts/reproduce-balance-record.ts            # verify local docs/balance-record.json & SVG
 *   node scripts/reproduce-balance-record.ts --verify   # explicit verify mode (default)
 *   node scripts/reproduce-balance-record.ts --write    # regenerate docs/balance-record.json & SVG
 *
 * Never mutates .playtestforge-data/, .playtestforge-artifacts/, game/, or shared/.
 * Requires no network access, no secrets, no local LLM, and no Shared File Space access.
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { loadBaseCatalog } from "../game/catalog.ts";
import { evaluatePatchPolicy } from "../game/patch.ts";
import { runPairedValidation, runSimulationSummary } from "../game/simulate.ts";
import { demoStudy, evaluateTrusted } from "../agent/lib/study-adapters.ts";
import { checkEdit, parseStudy, studyDigest, summarize } from "../shared/balance-study.ts";
import {
  BOT_POLICY_CAVEAT,
  DEFAULT_VALIDATION_GATE,
  PATCH_POLICY_LIMITS,
  type ArchetypeId,
  type BalancePatch,
  type BootstrapCI,
  type PairedValidationReport,
  type SimulationSummary,
  type ValidationGatePolicy,
} from "../shared/contracts.ts";

const FROZEN_CORE_FILES = [
  "cards.json",
  "engine.ts",
  "bots.ts",
  "simulate.ts",
  "patch.ts",
  "catalog.ts",
  "rng.ts",
] as const;

const EXPECTED_CORE_SHA256 =
  "68f0b747536ed4e6e3745e4dd521ef521ada1153bf7f87c2af5a996f772222b9";

const ARCHIVED_PRINT_GATE: ValidationGatePolicy = {
  minArchetypeWinRate: 0.42,
  maxArchetypeWinRate: 0.58,
  minMatchupWinRate: 0.36,
  maxMatchupWinRate: 0.64,
  maxStalemateRate: 0.25,
  maxStalemateIncrease: 0.08,
};

const CURRENT_POLICY_GATE: ValidationGatePolicy = { ...DEFAULT_VALIDATION_GATE };

interface GuildMetric {
  wins: number;
  appearances: number;
  mean: number;
  lower95: number;
  upper95: number;
  resamples: number;
}

interface MatchupMetric {
  deckA: ArchetypeId;
  deckB: ArchetypeId;
  winsA: number;
  games: number;
  winRateA: number;
  lower95: number;
  upper95: number;
  medianWinTurn: number;
  stalemateRate: number;
}

interface PairedMatchupComparison {
  deckA: ArchetypeId;
  deckB: ArchetypeId;
  gamesPerArm: number;
  baselineWinsA: number;
  patchedWinsA: number;
  baselineWinRate: number;
  patchedWinRate: number;
  delta: number;
  deltaLower95: number;
  deltaUpper95: number;
  baselineMedianTurn: number;
  patchedMedianTurn: number;
  baselineStalemateRate: number;
  patchedStalemateRate: number;
}

interface GateEvaluationSummary {
  policyName: string;
  passed: boolean;
  passedCount: number;
  totalChecks: number;
  exportAllowed: boolean;
  failedCheckIds: string[];
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    observed: string;
    threshold: string;
  }>;
}

interface PairedBatchRecord {
  id: string;
  label: string;
  category:
    | "primary_draw_patch_batch"
    | "additional_draw_patch_split"
    | "failed_candidate"
    | "alternate_cap_regression";
  evidenceType:
    | "direct_simulator_archive"
    | "live_eve_session_and_same_seed_recheck"
    | "direct_simulator_sensitivity"
    | "direct_simulator_diagnostic_reproduction";
  freshness: "fresh_holdout" | "archival_recheck" | "historical_split" | "diagnostic_subset";
  startSeed: number;
  endSeed: number;
  pairCount: number;
  matchesPerArm: number;
  appearancesPerGuildPerArm: number;
  matchesPerMatchupPerArm: number;
  patch: BalancePatch;
  baselineSpreadPp: number;
  patchedSpreadPp: number;
  baselineStalemateRate: number;
  patchedStalemateRate: number;
  baselineGuilds: Record<ArchetypeId, GuildMetric>;
  patchedGuilds: Record<ArchetypeId, GuildMetric>;
  guildDeltas: Record<ArchetypeId, BootstrapCI>;
  matchups: PairedMatchupComparison[];
  archivedGate: GateEvaluationSummary;
  currentGate: GateEvaluationSummary;
  note: string;
}

interface RedactedLiveReceipt {
  id: string;
  provenanceClass: "frozen_local_loopback_receipt";
  localHarnessRef: string;
  payloadMode: "driver_prescribed_and_decided" | "unconstrained_model_choice_with_driver_approval";
  gameId: string;
  rulesVersion: string;
  driver: string;
  sessionIdRedacted: string;
  decision: "approve" | "deny" | "programmatic_denial";
  studyDigest: string | null;
  receiptDigest: string | null;
  reservationSlot: number | null;
  holdoutSeeds: [number, number] | null;
  editSummary: string;
  targetRange: [number, number] | null;
  targetUnit: string | null;
  outcomeState: string;
  beforeMean: number | null;
  afterMean: number | null;
  sampleCountPerArm: number | null;
  targetGroupSampleCountPerArm: number | null;
  missingCount: number | null;
  passedAtTimeOfRun: boolean | null;
  recheckedCurrentPolicyPassed: boolean | null;
  note: string;
}

function roundNum(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function spreadPp(guilds: Record<ArchetypeId, GuildMetric>): number {
  const means = [guilds.smuggler.mean, guilds.merchant.mean, guilds.dockwarden.mean];
  return roundNum((Math.max(...means) - Math.min(...means)) * 100, 3);
}

function buildGuildRecord(
  summary: SimulationSummary,
  pairCount: number,
): Record<ArchetypeId, GuildMetric> {
  const appearances = pairCount * 4;
  const result = {} as Record<ArchetypeId, GuildMetric>;
  for (const arch of ["smuggler", "merchant", "dockwarden"] as const) {
    const ci = summary.archetypeWinRates[arch];
    result[arch] = {
      wins: Math.round(ci.mean * appearances),
      appearances,
      mean: roundNum(ci.mean, 6),
      lower95: roundNum(ci.lower95, 6),
      upper95: roundNum(ci.upper95, 6),
      resamples: ci.resamples,
    };
  }
  return result;
}

function evaluateGatePolicy(
  report: PairedValidationReport,
  policyName: string,
  policy: ValidationGatePolicy,
): GateEvaluationSummary {
  const checks: GateEvaluationSummary["checks"] = [];
  for (const arch of ["smuggler", "merchant", "dockwarden"] as const) {
    const wr = report.patched.archetypeWinRates[arch].mean;
    const passed = wr >= policy.minArchetypeWinRate && wr <= policy.maxArchetypeWinRate;
    checks.push({
      id: `archetype_wr_${arch}`,
      label: `${arch} overall win rate (bot policy)`,
      passed,
      observed: `${(wr * 100).toFixed(3)}%`,
      threshold: `${(policy.minArchetypeWinRate * 100).toFixed(0)}%-${(policy.maxArchetypeWinRate * 100).toFixed(0)}%`,
    });
  }
  for (const m of report.matchupDeltas) {
    const wr = m.patchedWinRate;
    const passed = wr >= policy.minMatchupWinRate && wr <= policy.maxMatchupWinRate;
    checks.push({
      id: `matchup_wr_${m.deckA}_vs_${m.deckB}`,
      label: `${m.deckA} vs ${m.deckB} win rate`,
      passed,
      observed: `${(wr * 100).toFixed(2)}%`,
      threshold: `${(policy.minMatchupWinRate * 100).toFixed(0)}%-${(policy.maxMatchupWinRate * 100).toFixed(0)}%`,
    });
  }
  const stale = report.patched.overallStalemateRate;
  checks.push({
    id: "stalemate_cap",
    label: "Overall turn-cap stalemate rate",
    passed: stale <= policy.maxStalemateRate,
    observed: `${(stale * 100).toFixed(1)}%`,
    threshold: `<= ${(policy.maxStalemateRate * 100).toFixed(0)}%`,
  });
  const staleDelta = stale - report.baseline.overallStalemateRate;
  checks.push({
    id: "stalemate_increase",
    label: "Stalemate rate increase vs baseline",
    passed: staleDelta <= policy.maxStalemateIncrease,
    observed: `${staleDelta >= 0 ? "+" : ""}${(staleDelta * 100).toFixed(1)}%`,
    threshold: `<= +${(policy.maxStalemateIncrease * 100).toFixed(0)}%`,
  });

  const failedCheckIds = checks.filter((c) => !c.passed).map((c) => c.id);
  const passed = failedCheckIds.length === 0;
  return {
    policyName,
    passed,
    passedCount: checks.length - failedCheckIds.length,
    totalChecks: checks.length,
    exportAllowed: passed,
    failedCheckIds,
    checks,
  };
}

function summarizePairedBatch(params: {
  id: string;
  label: string;
  category: PairedBatchRecord["category"];
  evidenceType: PairedBatchRecord["evidenceType"];
  freshness: PairedBatchRecord["freshness"];
  splitKind: "validation" | "retune_validation";
  startSeed: number;
  pairCount: number;
  patch: BalancePatch;
  note: string;
  catalog: ReturnType<typeof loadBaseCatalog>;
}): PairedBatchRecord {
  const report = runPairedValidation({
    splitKind: params.splitKind,
    startSeed: params.startSeed,
    pairCount: params.pairCount,
    patch: params.patch,
    catalog: params.catalog,
    gatePolicy: CURRENT_POLICY_GATE,
    bootstrapResamples: 1000,
    executableLabel: "node scripts/reproduce-balance-record.ts",
  });

  const baselineGuilds = buildGuildRecord(report.baseline, params.pairCount);
  const patchedGuilds = buildGuildRecord(report.patched, params.pairCount);
  const gamesPerMatchup = params.pairCount * 2;

  const matchups: PairedMatchupComparison[] = report.matchupDeltas.map((m) => ({
    deckA: m.deckA,
    deckB: m.deckB,
    gamesPerArm: gamesPerMatchup,
    baselineWinsA: Math.round(m.baselineWinRate * gamesPerMatchup),
    patchedWinsA: Math.round(m.patchedWinRate * gamesPerMatchup),
    baselineWinRate: roundNum(m.baselineWinRate, 6),
    patchedWinRate: roundNum(m.patchedWinRate, 6),
    delta: roundNum(m.delta, 6),
    deltaLower95: roundNum(m.deltaCI.lower95, 6),
    deltaUpper95: roundNum(m.deltaCI.upper95, 6),
    baselineMedianTurn: m.baselineMedianTurn,
    patchedMedianTurn: m.patchedMedianTurn,
    baselineStalemateRate: roundNum(m.baselineStalemateRate, 6),
    patchedStalemateRate: roundNum(m.patchedStalemateRate, 6),
  }));

  const guildDeltas = {} as Record<ArchetypeId, BootstrapCI>;
  for (const arch of ["smuggler", "merchant", "dockwarden"] as const) {
    const d = report.archetypeDeltas[arch];
    guildDeltas[arch] = {
      mean: roundNum(d.mean, 6),
      lower95: roundNum(d.lower95, 6),
      upper95: roundNum(d.upper95, 6),
      resamples: d.resamples,
    };
  }

  return {
    id: params.id,
    label: params.label,
    category: params.category,
    evidenceType: params.evidenceType,
    freshness: params.freshness,
    startSeed: params.startSeed,
    endSeed: params.startSeed + params.pairCount - 1,
    pairCount: params.pairCount,
    matchesPerArm: params.pairCount * 6,
    appearancesPerGuildPerArm: params.pairCount * 4,
    matchesPerMatchupPerArm: gamesPerMatchup,
    patch: params.patch,
    baselineSpreadPp: spreadPp(baselineGuilds),
    patchedSpreadPp: spreadPp(patchedGuilds),
    baselineStalemateRate: roundNum(report.baseline.overallStalemateRate, 6),
    patchedStalemateRate: roundNum(report.patched.overallStalemateRate, 6),
    baselineGuilds,
    patchedGuilds,
    guildDeltas,
    matchups,
    archivedGate: evaluateGatePolicy(report, "archived_42_58_guild_36_64_matchup", ARCHIVED_PRINT_GATE),
    currentGate: evaluateGatePolicy(report, "current_45_55_all_guilds_and_matchups", CURRENT_POLICY_GATE),
    note: params.note,
  };
}

function summarizeDiscoveryCohort(params: {
  id: string;
  label: string;
  startSeed: number;
  pairCount: number;
  catalog: ReturnType<typeof loadBaseCatalog>;
  note: string;
}) {
  const sim = runSimulationSummary({
    splitKind: "exploration",
    startSeed: params.startSeed,
    pairCount: params.pairCount,
    patch: null,
    catalog: params.catalog,
    bootstrapResamples: 1000,
    executableLabel: "node scripts/reproduce-balance-record.ts",
  });
  const guilds = buildGuildRecord(sim, params.pairCount);
  const gamesPerMatchup = params.pairCount * 2;
  const matchups: MatchupMetric[] = sim.matchups.map((m) => ({
    deckA: m.deckA,
    deckB: m.deckB,
    winsA: Math.round(m.deckAWinRate * gamesPerMatchup),
    games: gamesPerMatchup,
    winRateA: roundNum(m.deckAWinRate, 6),
    lower95: roundNum(m.deckAWinRateCI.lower95, 6),
    upper95: roundNum(m.deckAWinRateCI.upper95, 6),
    medianWinTurn: m.medianWinTurn,
    stalemateRate: roundNum(m.stalemateRate, 6),
  }));
  const topCardLift = sim.cardLift.slice(0, 5).map((c) => ({
    cardId: c.cardId,
    cardName: c.cardName,
    archetype: c.archetype,
    gamesPlayedIn: c.gamesPlayedIn,
    winRateWhenPlayed: roundNum(c.winRateWhenPlayed, 4),
    winRateWhenNotPlayed: roundNum(c.winRateWhenNotPlayed, 4),
    winRateLift: roundNum(c.winRateLift, 4),
  }));
  return {
    id: params.id,
    label: params.label,
    startSeed: params.startSeed,
    endSeed: params.startSeed + params.pairCount - 1,
    pairCount: params.pairCount,
    totalMatches: params.pairCount * 6,
    appearancesPerGuild: params.pairCount * 4,
    matchesPerMatchup: gamesPerMatchup,
    spreadPp: spreadPp(guilds),
    overallP1WinRate: roundNum(sim.overallP1WinRate, 6),
    overallStalemateRate: roundNum(sim.overallStalemateRate, 6),
    guilds,
    matchups,
    topCardLift,
    note: params.note,
  };
}

async function computeChecksums(root: string) {
  const combined = crypto.createHash("sha256");
  const fileSha256: Record<string, string> = {};
  for (const filename of FROZEN_CORE_FILES) {
    const buf = await fs.readFile(path.join(root, "game", filename));
    fileSha256[`game/${filename}`] = crypto.createHash("sha256").update(buf).digest("hex");
    combined.update(buf);
  }
  const coreSha256 = combined.digest("hex");
  assert.equal(
    coreSha256,
    EXPECTED_CORE_SHA256,
    `Frozen Harbor Guild v1.0.0 core SHA-256 mismatch: expected ${EXPECTED_CORE_SHA256}, got ${coreSha256}`,
  );

  const samplePdf = await fs.readFile(
    path.join(root, "shared", "sample-exports", "harbor-guild-tide-ledger-draw-0.pdf"),
  );
  const sampleCsv = await fs.readFile(
    path.join(root, "shared", "sample-exports", "harbor-guild-tide-ledger-draw-0.csv"),
  );
  return {
    coreSha256,
    fileSha256,
    archivedSampleExports: {
      pdfPath: "shared/sample-exports/harbor-guild-tide-ledger-draw-0.pdf",
      pdfSha256: crypto.createHash("sha256").update(samplePdf).digest("hex"),
      csvPath: "shared/sample-exports/harbor-guild-tide-ledger-draw-0.csv",
      csvSha256: crypto.createHash("sha256").update(sampleCsv).digest("hex"),
      editionNote:
        "Historical print-and-play edition from archived 42-58% guild / 36-64% matchup gate on seeds 20001-20200. Not a current-policy release.",
    },
  };
}

function buildRedactedLiveReceipts(): RedactedLiveReceipt[] {
  return [
    {
      id: "live-harbor-current-policy-30401-30600",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "harbor-guild",
      rulesVersion: "1.0.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EEGN...[redacted]",
      decision: "approve",
      studyDigest: "68c06b11e077408a504c0a4b64f215419d6d5c11e866871883dbe1fa1447aa1f",
      receiptDigest: "efa5afa57c239f4a0f447035e02f97b54824a30d95828dc14fee8e8534f83287",
      reservationSlot: 2,
      holdoutSeeds: [30401, 30600],
      editSummary: "tide_ledger.draw: 1 -> 0",
      targetRange: [0.45, 0.55],
      targetUnit: "fraction",
      outcomeState: "validated",
      beforeMean: 0.89875,
      afterMean: 0.5275,
      sampleCountPerArm: 1200,
      targetGroupSampleCountPerArm: 800,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: true,
      note: "Controlled integration run (driver prescribed edit payload and approved): fresh holdout under current 45-55% policy (8/8 checks passed; 1,200 total matches/arm, 800 Smuggler appearances/arm). Same-seed deterministic replay reproduces all 6 rates exactly; replay is not a fifth batch. Live baseline kept unchanged.",
    },
    {
      id: "live-harbor-older-gate-30001-30200",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "harbor-guild",
      rulesVersion: "1.0.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9ECYT...[redacted]",
      decision: "approve",
      studyDigest: "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3",
      receiptDigest: "d4c57fd6c1273fa0f9d09fb541c6aacd523ec469f3be1c973727f93e2485706d",
      reservationSlot: 0,
      holdoutSeeds: [30001, 30200],
      editSummary: "tide_ledger.draw: 1 -> 0",
      targetRange: [0.42, 0.58],
      targetUnit: "fraction",
      outcomeState: "validated",
      beforeMean: 0.87875,
      afterMean: 0.46375,
      sampleCountPerArm: 1200,
      targetGroupSampleCountPerArm: 800,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: false,
      note: "Controlled integration run (driver prescribed edit payload and approved): passed archived 42-58% / 36-64% gate at time of run (1,200 total matches/arm, 800 Smuggler appearances/arm); fails current 45-55% gate on recheck (7/8 checks passed; gate failed on Smuggler vs Merchant = 43.50%).",
    },
    {
      id: "live-harbor-older-gate-30201-30400",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "harbor-guild",
      rulesVersion: "1.0.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EDBX...[redacted]",
      decision: "approve",
      studyDigest: "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3",
      receiptDigest: "869e0b486264268a82e694ccdc2a9518e0c64963c356be889811b2a7fff7ab48",
      reservationSlot: 1,
      holdoutSeeds: [30201, 30400],
      editSummary: "tide_ledger.draw: 1 -> 0",
      targetRange: [0.42, 0.58],
      targetUnit: "fraction",
      outcomeState: "failed",
      beforeMean: 0.8725,
      afterMean: 0.37375,
      sampleCountPerArm: 1200,
      targetGroupSampleCountPerArm: 800,
      missingCount: 0,
      passedAtTimeOfRun: false,
      recheckedCurrentPolicyPassed: false,
      note: "Controlled integration run (driver prescribed edit payload and approved): failed even the archived 42-58% gate (6/8 passed; Smuggler 37.375%) and fails 5/8 checks under the current 45-55% gate (3/8 passed; gate failed).",
    },
    {
      id: "live-race-30001-30200",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "trial-race",
      rulesVersion: "baseline",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9ECTA...[redacted]",
      decision: "approve",
      studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
      receiptDigest: "84bae2e512203883fe06ebd21a36b9fee5ff91eb5f27133f7845b75bf8278eea",
      reservationSlot: 0,
      holdoutSeeds: [30001, 30200],
      editSummary: "pace: 8 -> 10",
      targetRange: [50, 54],
      targetUnit: "seconds",
      outcomeState: "validated",
      beforeMean: 64.986134,
      afterMean: 51.988907,
      sampleCountPerArm: 200,
      targetGroupSampleCountPerArm: 200,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: true,
      note: "Controlled integration run (driver prescribed edit payload and approved): separate duration objective preserved independently of win/loss studies (200 matched ~520m deterministic courses/arm; 6-decimal receipt means match live float output within 1e-5 s).",
    },
    {
      id: "live-race-30201-30400",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "trial-race",
      rulesVersion: "baseline",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EDHW...[redacted]",
      decision: "approve",
      studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
      receiptDigest: "11fee37f3cae794eede1bd36428592179cce70a182a1e6caf00b121c9cb689f4",
      reservationSlot: 1,
      holdoutSeeds: [30201, 30400],
      editSummary: "pace: 8 -> 10",
      targetRange: [50, 54],
      targetUnit: "seconds",
      outcomeState: "validated",
      beforeMean: 65.021986,
      afterMean: 52.017589,
      sampleCountPerArm: 200,
      targetGroupSampleCountPerArm: 200,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: true,
      note: "Controlled integration run (driver prescribed edit payload and approved): enriched approval prompt check on fresh race holdout 30201-30400 (200 matched courses/arm; 6-decimal receipt means match live float output within 1e-5 s).",
    },
    {
      id: "live-race-denied-1",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "trial-race",
      rulesVersion: "baseline",
      driver: "automated test driver (prescribed edit payload and supplied denial, not a human)",
      sessionIdRedacted: "session_01M9ED1S...[redacted]",
      decision: "deny",
      studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
      receiptDigest: null,
      reservationSlot: null,
      holdoutSeeds: null,
      editSummary: "pace: 8 -> 10",
      targetRange: [50, 54],
      targetUnit: "seconds",
      outcomeState: "denied",
      beforeMean: null,
      afterMean: null,
      sampleCountPerArm: null,
      targetGroupSampleCountPerArm: null,
      missingCount: 0,
      passedAtTimeOfRun: null,
      recheckedCurrentPolicyPassed: null,
      note: "Controlled integration run (driver prescribed edit payload and denied): explicit denial in new session; zero trial executed even though same edit was approved in another session.",
    },
    {
      id: "live-race-denied-2",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "trial-race",
      rulesVersion: "baseline",
      driver: "automated test driver (prescribed edit payload and supplied denial, not a human)",
      sessionIdRedacted: "session_01M9EDMJ...[redacted]",
      decision: "deny",
      studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
      receiptDigest: null,
      reservationSlot: null,
      holdoutSeeds: null,
      editSummary: "pace: 8 -> 10",
      targetRange: [50, 54],
      targetUnit: "seconds",
      outcomeState: "denied",
      beforeMean: null,
      afterMean: null,
      sampleCountPerArm: null,
      targetGroupSampleCountPerArm: null,
      missingCount: 0,
      passedAtTimeOfRun: null,
      recheckedCurrentPolicyPassed: null,
      note: "Controlled integration run (driver prescribed edit payload and denied): enriched prompt denial check; zero holdout reserved, trial=null.",
    },
    {
      id: "live-import-cinder-run-1",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "cinder-run",
      rulesVersion: "0.1.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9ED3D...[redacted]",
      decision: "approve",
      studyDigest: "adcf71850da0dac3b7903d89f705d73eef9ca8c74da4249172f443abd9114494",
      receiptDigest: "c0fe131cd0fa396e13d57ad6cac4f2281cdbc358e23dde047f637e5434e558d3",
      reservationSlot: null,
      holdoutSeeds: null,
      editSummary: "wave_count: 8 -> 7",
      targetRange: [180, 210],
      targetUnit: "s",
      outcomeState: "hypothesis-only",
      beforeMean: 238,
      afterMean: null,
      sampleCountPerArm: null,
      targetGroupSampleCountPerArm: null,
      missingCount: 1,
      passedAtTimeOfRun: null,
      recheckedCurrentPolicyPassed: null,
      note: "Controlled integration run (driver prescribed edit payload and approved): imported synthetic duration logs from examples/duration-study.json (12 finite standard rows, 1 null missing, 2 blitz rows = 15 total). No trusted simulator registered; trial=null, hypothesis recorded only.",
    },
    {
      id: "live-import-cinder-run-2",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "cinder-run",
      rulesVersion: "0.1.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EDPF...[redacted]",
      decision: "approve",
      studyDigest: "adcf71850da0dac3b7903d89f705d73eef9ca8c74da4249172f443abd9114494",
      receiptDigest: "e79bc9178cb591788f7ea1cbf555873d6e6e65a5f4dca97b934019c53c53fcd1",
      reservationSlot: null,
      holdoutSeeds: null,
      editSummary: "wave_count: 8 -> 7",
      targetRange: [180, 210],
      targetUnit: "s",
      outcomeState: "hypothesis-only",
      beforeMean: 238,
      afterMean: null,
      sampleCountPerArm: null,
      targetGroupSampleCountPerArm: null,
      missingCount: 1,
      passedAtTimeOfRun: null,
      recheckedCurrentPolicyPassed: null,
      note: "Controlled integration run (driver prescribed edit payload and approved): enriched prompt import check confirming hypothesis-only state and 1 null missing row reported separately from 0.",
    },
    {
      id: "live-legacy-diagnostic-3-sessions",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/diagnose-live-local.ts",
      payloadMode: "unconstrained_model_choice_with_driver_approval",
      gameId: "harbor-guild",
      rulesVersion: "1.0.0",
      driver: "automated test driver (unconstrained model edit selection in S1; driver supplied approve/deny decisions, not a human)",
      sessionIdRedacted: "3 loopback sessions [redacted]",
      decision: "approve",
      studyDigest: null,
      receiptDigest: null,
      reservationSlot: null,
      holdoutSeeds: [10001, 10050],
      editSummary: "S1: tide_ledger.draw 1->0 (model-chosen, approved, 50-pair diagnostic); S2: tide_ledger.cost 2->3 (driver denied); S3: tide_ledger.cost 2->0 (programmatic denial, 0 prompts)",
      targetRange: [0.42, 0.58],
      targetUnit: "fraction",
      outcomeState: "local_diagnostic_complete",
      beforeMean: null,
      afterMean: null,
      sampleCountPerArm: 300,
      targetGroupSampleCountPerArm: 200,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: null,
      note: "Earlier 3-session loopback diagnostic on legacy Harbor tools (S1 allowed unconstrained model selection of a single-number edit; 50-pair diagnostic artifact, 300 total matches/arm = 200 Smuggler appearances/arm, not a 200-pair benchmark or release PDF).",
    },
    {
      id: "live-arena-duel-30001-30200",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "arena-duel",
      rulesVersion: "1.0.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EGAC...[redacted]",
      decision: "approve",
      studyDigest: "19aa1fd51f19ce320fcc62b038eba70f3772da4f5eaaa7eb0966be5f2f406d30",
      receiptDigest: "b644dcdd103c88a72bcbd1d6769aa7fa0caed92a04c2760daa4e2ad54d0693ee",
      reservationSlot: 0,
      holdoutSeeds: [30001, 30200],
      editSummary: "vanguard.strike_damage: 12 -> 10",
      targetRange: [0.45, 0.55],
      targetUnit: "fraction",
      outcomeState: "validated",
      beforeMean: 0.8675,
      afterMean: 0.4875,
      sampleCountPerArm: 400,
      targetGroupSampleCountPerArm: 400,
      missingCount: 0,
      passedAtTimeOfRun: true,
      recheckedCurrentPolicyPassed: true,
      note: "Controlled integration run (driver prescribed edit payload and approved): local source-registered non-card 1v1 combat simulator (zero cards/decks/economy), 200 fresh initiative-swapped seeds 30001-30200 (400 duels/arm), Vanguard 86.75% (347/400) -> 48.75% (195/400), Ranger 13.25% -> 51.25%. Simulated model, zero live writes.",
    },
    {
      id: "live-import-bastion-skirmish-logs",
      provenanceClass: "frozen_local_loopback_receipt",
      localHarnessRef: "scripts/check-live-study.ts",
      payloadMode: "driver_prescribed_and_decided",
      gameId: "bastion-skirmish",
      rulesVersion: "0.4.0",
      driver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
      sessionIdRedacted: "session_01M9EGGK...[redacted]",
      decision: "approve",
      studyDigest: "c8315d173e568236de48931e1142e6ac9b6bc4e0746b6dbaf40025c8157c4564",
      receiptDigest: "416d647193af0a7105c8f0fbda6b0772eb9a150814d507b3ab5f060b41f634e8",
      reservationSlot: null,
      holdoutSeeds: null,
      editSummary: "striker.base_damage: 18 -> 16",
      targetRange: [0.45, 0.55],
      targetUnit: "fraction",
      outcomeState: "hypothesis-only",
      beforeMean: 0.75,
      afterMean: null,
      sampleCountPerArm: null,
      targetGroupSampleCountPerArm: null,
      missingCount: 1,
      passedAtTimeOfRun: null,
      recheckedCurrentPolicyPassed: null,
      note: "Controlled integration run (driver prescribed edit payload and approved): synthetic logs-only non-card win/loss import from examples/win-loss-logs-only.json marked observed (18/24 finite striker wins = 75.00%, 1 null missing row, 2 warden rows = 27 total; not real human playtest data). No trusted simulator registered; trial=null, hypothesis-only.",
    },
  ];
}

function buildReservationLedger() {
  return {
    provenanceClass: "frozen_local_holdout_ledger",
    verificationBoundary:
      "Slot timestamps and reservation history are frozen provenance transcribed from local .playtestforge-data/holdouts/ (which is gitignored and does not travel in a clean checkout). Scope digests and current study digests are recomputed and cross-checked by scripts/reproduce-balance-record.ts --verify.",
    scopes: [
      {
        gameId: "harbor-guild",
        rulesVersion: "1.0.0",
        scopeDigest: "45de04138921adb441e3e26976bca141052bc396515d109c759bf1ff6cdb1d45",
        note: "Scoped to (harbor-guild, 1.0.0) so updating the policy digest (a9cd1bd4... -> 68c06b11...) advanced to slot 2 without resetting or reusing earlier seeds.",
        slots: [
          {
            slot: 0,
            studyDigest: "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3",
            policyAtTime: "archived_42_58_guild_36_64_matchup",
            startSeed: 30001,
            endSeed: 30200,
            reservedAtUtc: "2026-12-09T21:58:03.567Z",
          },
          {
            slot: 1,
            studyDigest: "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3",
            policyAtTime: "archived_42_58_guild_36_64_matchup",
            startSeed: 30201,
            endSeed: 30400,
            reservedAtUtc: "2026-12-09T22:07:07.521Z",
          },
          {
            slot: 2,
            studyDigest: "68c06b11e077408a504c0a4b64f215419d6d5c11e866871883dbe1fa1447aa1f",
            policyAtTime: "current_45_55_all_guilds_and_matchups",
            startSeed: 30401,
            endSeed: 30600,
            reservedAtUtc: "2026-12-09T22:26:57.002Z",
          },
        ],
      },
      {
        gameId: "trial-race",
        rulesVersion: "baseline",
        scopeDigest: "195d261da69ee1b72ce210740b5eeb267f40a0d39778e15cd43b30ee55596bbc",
        note: "Isolated from Harbor Guild and Arena Duel holdouts by sha256(['trial-race', 'baseline']).",
        slots: [
          {
            slot: 0,
            studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
            policyAtTime: "duration_target_50_54_seconds",
            startSeed: 30001,
            endSeed: 30200,
            reservedAtUtc: "2026-12-09T21:56:12.087Z",
          },
          {
            slot: 1,
            studyDigest: "735240e5749dd7634e1da7b8f94f2283947b94fa59be217a267de354ec43a540",
            policyAtTime: "duration_target_50_54_seconds",
            startSeed: 30201,
            endSeed: 30400,
            reservedAtUtc: "2026-12-09T22:08:24.974Z",
          },
        ],
      },
      {
        gameId: "arena-duel",
        rulesVersion: "1.0.0",
        scopeDigest: "5bdd3c5688da7e453d366d5484848f6af5d0093ad90dc8f2d90d6c729646fabc",
        note: "Isolated from Harbor Guild and Trial Race holdouts by sha256(['arena-duel', '1.0.0']).",
        slots: [
          {
            slot: 0,
            studyDigest: "19aa1fd51f19ce320fcc62b038eba70f3772da4f5eaaa7eb0966be5f2f406d30",
            policyAtTime: "non_card_win_rate_45_55_both_sides",
            startSeed: 30001,
            endSeed: 30200,
            reservedAtUtc: "2026-12-09T22:58:19.735Z",
          },
        ],
      },
    ],
  };
}

async function computeRecord(root: string) {
  const checksums = await computeChecksums(root);
  const catalog = loadBaseCatalog();

  const drawPatch: BalancePatch = {
    patchId: "patch-tide-ledger-draw-0",
    title: "Remove Tide Ledger Bonus Draw (draw: 1 -> 0)",
    rationale: "Disable Tide Ledger bonus draw while keeping +2 Coin refund and 3 triggers/turn intact.",
    edits: [{ cardId: "tide_ledger", field: "draw", from: 1, to: 0 }],
  };

  const refund1Patch: BalancePatch = {
    patchId: "patch-tide-ledger-refund-1",
    title: "Reduce Tide Ledger Coin Refund (coinRefund: 2 -> 1)",
    rationale: "Smaller refund nerf retaining bonus trigger draw (valid-but-insufficient failure case).",
    edits: [{ cardId: "tide_ledger", field: "coinRefund", from: 2, to: 1 }],
  };

  const refund0Patch: BalancePatch = {
    patchId: "patch-tide-ledger-refund-0",
    title: "Remove Tide Ledger Coin Refund (coinRefund: 2 -> 0)",
    rationale: "Harsh refund removal retaining bonus draw (over-nerf failure case).",
    edits: [{ cardId: "tide_ledger", field: "coinRefund", from: 2, to: 0 }],
  };

  const cap1Patch: BalancePatch = {
    patchId: "patch-tide-ledger-cap-1",
    title: "Cap Tide Ledger Triggers Per Turn (triggersPerTurn: 3 -> 1)",
    rationale: "Alternate single-number cap experiment (preserved strictly as alternate/regression, distinct from draw 1 -> 0).",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
  };

  // 1. Discovery cohorts
  const discoveryCohorts = [
    summarizeDiscoveryCohort({
      id: "discovery-1-200",
      label: "Primary Study Discovery Cohort (seeds 1-200)",
      startSeed: 1,
      pairCount: 200,
      catalog,
      note: "Baseline simulated cohort packaged in built-in harbor-guild study (2,400 guild-appearance rows, 800 Smuggler appearances, 0 missing).",
    }),
    summarizeDiscoveryCohort({
      id: "exploration-1001-1200",
      label: "Legacy Engine Exploration Split (seeds 1001-1200)",
      startSeed: 1001,
      pairCount: 200,
      catalog,
      note: "Disjoint baseline exploration split used in frozen v1.0.0 engine handoffs.",
    }),
  ];

  // 2. Primary 4 matched draw: 1 -> 0 batches (the 4-batch consistency series)
  const primaryMatchedBatches: PairedBatchRecord[] = [
    summarizePairedBatch({
      id: "draw-0-batch-20001-20200",
      label: "Archived Print Edition / Retune Split (seeds 20001-20200)",
      category: "primary_draw_patch_batch",
      evidenceType: "direct_simulator_archive",
      freshness: "archival_recheck",
      splitKind: "retune_validation",
      startSeed: 20001,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Passed archived 42-58% guild / 36-64% matchup gate (8/8) and produced the historical PDF/CSV. Fails current 45-55% gate (7/8; Smuggler vs Merchant = 43.25%).",
    }),
    summarizePairedBatch({
      id: "draw-0-batch-30001-30200",
      label: "Live eve Holdout Slot 0 (seeds 30001-30200)",
      category: "primary_draw_patch_batch",
      evidenceType: "live_eve_session_and_same_seed_recheck",
      freshness: "archival_recheck",
      splitKind: "retune_validation",
      startSeed: 30001,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Live local eve session (automated test driver approval) under archived 42-58% gate (passed at run time). Fails current 45-55% gate on recheck (7/8; Smuggler vs Merchant = 43.50%).",
    }),
    summarizePairedBatch({
      id: "draw-0-batch-30201-30400",
      label: "Live eve Holdout Slot 1 (seeds 30201-30400)",
      category: "primary_draw_patch_batch",
      evidenceType: "live_eve_session_and_same_seed_recheck",
      freshness: "archival_recheck",
      splitKind: "retune_validation",
      startSeed: 30201,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Live local eve session (automated test driver approval). Failed archived 42-58% gate (Smuggler 37.375%) and fails 5 of 8 checks under current 45-55% gate (3/8 passed).",
    }),
    summarizePairedBatch({
      id: "draw-0-batch-30401-30600",
      label: "Fresh Current-Policy Live eve Holdout Slot 2 (seeds 30401-30600)",
      category: "primary_draw_patch_batch",
      evidenceType: "live_eve_session_and_same_seed_recheck",
      freshness: "fresh_holdout",
      splitKind: "retune_validation",
      startSeed: 30401,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Headline fresh holdout via live local eve session (automated test driver, not human). Passed 8/8 current 45-55% checks (Smuggler 719 -> 422 / 800; spread 61.25 -> 5.625 pp). Baseline kept unchanged because 3 prior batches failed.",
    }),
  ];

  // 3. Additional historical / diagnostic splits of draw: 1 -> 0
  const additionalDrawSplits: PairedBatchRecord[] = [
    summarizePairedBatch({
      id: "draw-0-exploration-1001-1200",
      label: "Direct Simulator Exploration Sensitivity (seeds 1001-1200)",
      category: "additional_draw_patch_split",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 1001,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Direct simulator check from frozen engine handoff. Passed archived 42-58%/36-64% gate (8/8); fails current 45-55% gate (6/8; Smuggler 44.50%, Smuggler vs Merchant 41.00%).",
    }),
    summarizePairedBatch({
      id: "draw-0-validation-10001-10200",
      label: "Direct Simulator Disjoint Validation (seeds 10001-10200)",
      category: "additional_draw_patch_split",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 200,
      patch: drawPatch,
      catalog,
      note: "Direct simulator validation split from frozen engine handoff. Passed archived 42-58%/36-64% gate (8/8); fails current 45-55% gate (7/8; Smuggler vs Merchant 43.75%).",
    }),
    summarizePairedBatch({
      id: "draw-0-validation-10001-10100",
      label: "Direct Simulator Validation-100 Subset (seeds 10001-10100)",
      category: "additional_draw_patch_split",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "diagnostic_subset",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 100,
      patch: drawPatch,
      catalog,
      note: "100-pair subset of 10001-10200 (600 matches/arm) documented in frozen engine handoff; not an independent cohort.",
    }),
    summarizePairedBatch({
      id: "draw-0-diagnostic-10001-10050",
      label: "Local Diagnostic 50-Pair Subset (seeds 10001-10050)",
      category: "additional_draw_patch_split",
      evidenceType: "direct_simulator_diagnostic_reproduction",
      freshness: "diagnostic_subset",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 50,
      patch: drawPatch,
      catalog,
      note: "50-pair local diagnostic subset (300 matches/arm) exercised in scripts/diagnose-live-local.ts; not a 200-pair benchmark.",
    }),
  ];

  // 4. Failed candidate edits (insufficient nerf & over-nerf)
  const failedCandidates: PairedBatchRecord[] = [
    summarizePairedBatch({
      id: "failed-refund-1-10001-10200",
      label: "Failed Candidate: coinRefund 2 -> 1 on Disjoint Validation (seeds 10001-10200)",
      category: "failed_candidate",
      evidenceType: "direct_simulator_archive",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 200,
      patch: refund1Patch,
      catalog,
      note: "Primary failed candidate (valid-but-insufficient): keeps bonus draw, drops Smuggler only to 76.50%. Fails 5/8 checks under both archived and current gates; export blocked.",
    }),
    summarizePairedBatch({
      id: "failed-refund-1-1001-1200",
      label: "Failed Candidate: coinRefund 2 -> 1 on Exploration (seeds 1001-1200)",
      category: "failed_candidate",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 1001,
      pairCount: 200,
      patch: refund1Patch,
      catalog,
      note: "Sensitivity split from frozen handoff; fails 5/8 checks under both gates; export blocked.",
    }),
    summarizePairedBatch({
      id: "failed-refund-1-20001-20200",
      label: "Failed Candidate: coinRefund 2 -> 1 on Retune (seeds 20001-20200)",
      category: "failed_candidate",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "retune_validation",
      startSeed: 20001,
      pairCount: 200,
      patch: refund1Patch,
      catalog,
      note: "Sensitivity split from frozen handoff; fails 5/8 checks under both gates; export blocked.",
    }),
    summarizePairedBatch({
      id: "failed-refund-0-10001-10100",
      label: "Failed Candidate (Over-Nerf): coinRefund 2 -> 0 (seeds 10001-10100, unit test split)",
      category: "failed_candidate",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "diagnostic_subset",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 100,
      patch: refund0Patch,
      catalog,
      note: "Over-nerf failure case exercised in game/tests/simulate.test.ts (100 pairs = 600 matches/arm); export blocked.",
    }),
    summarizePairedBatch({
      id: "failed-refund-0-10001-10200",
      label: "Failed Candidate (Over-Nerf): coinRefund 2 -> 0 (seeds 10001-10200, full 200 pairs)",
      category: "failed_candidate",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 200,
      patch: refund0Patch,
      catalog,
      note: "Full 200-pair check of coinRefund 2 -> 0 (1,200 matches/arm); fails both archived and current gates; export blocked.",
    }),
  ];

  // 5. Alternate cap (triggersPerTurn: 3 -> 1) sensitivity / regression series
  const alternateCapSensitivity: PairedBatchRecord[] = [
    summarizePairedBatch({
      id: "alt-cap-1-1001-1200",
      label: "Alternate Cap (triggersPerTurn 3 -> 1) on Exploration (seeds 1001-1200)",
      category: "alternate_cap_regression",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 1001,
      pairCount: 200,
      patch: cap1Patch,
      catalog,
      note: "ALTERNATE ONLY (distinct from draw 1 -> 0). Preserved as a separate direct-simulator sensitivity split on seeds 1001-1200.",
    }),
    summarizePairedBatch({
      id: "alt-cap-1-10001-10200",
      label: "Alternate Cap (triggersPerTurn 3 -> 1) on Disjoint Validation (seeds 10001-10200)",
      category: "alternate_cap_regression",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 200,
      patch: cap1Patch,
      catalog,
      note: "ALTERNATE ONLY. Passed archived 42-58%/36-64% gate (8/8), fails current 45-55% gate (7/8; Smuggler vs Merchant = 44.75%) as asserted in game/tests/simulate.test.ts.",
    }),
    summarizePairedBatch({
      id: "alt-cap-1-10001-10100",
      label: "Alternate Cap (triggersPerTurn 3 -> 1) on Validation-100 (seeds 10001-10100)",
      category: "alternate_cap_regression",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "diagnostic_subset",
      splitKind: "validation",
      startSeed: 10001,
      pairCount: 100,
      patch: cap1Patch,
      catalog,
      note: "ALTERNATE ONLY. 100-pair sensitivity subset of 10001-10200 (not an independent cohort).",
    }),
    summarizePairedBatch({
      id: "alt-cap-1-20001-20200",
      label: "Alternate Cap (triggersPerTurn 3 -> 1) on Disjoint Retune (seeds 20001-20200)",
      category: "alternate_cap_regression",
      evidenceType: "direct_simulator_sensitivity",
      freshness: "historical_split",
      splitKind: "retune_validation",
      startSeed: 20001,
      pairCount: 200,
      patch: cap1Patch,
      catalog,
      note: "ALTERNATE ONLY. Passes both archived and current 45-55% gates on 20001-20200 (8/8) as asserted in game/tests/simulate.test.ts; never combined with draw 1 -> 0.",
    }),
  ];

  // 6. Programmatic guardrail denials (verified directly via evaluatePatchPolicy)
  const denialFixtures: Array<{ id: string; label: string; patch: BalancePatch }> = [
    {
      id: "denied-out-of-bounds-multi-card",
      label: "Out-of-bounds multi-card rewrite (recorded-replay.json Case A)",
      patch: {
        patchId: "denied-out-of-bounds-demo",
        title: "Out-of-Bounds Multi-Card Rewrite (Policy Denial Check)",
        rationale: "Demonstrates hard approval guardrail rejecting cost=0, cargo=5, and >2 unique cards.",
        edits: [
          { cardId: "tide_ledger", field: "cost", from: 2, to: 0 },
          { cardId: "bribe_dockmaster", field: "cargo", from: 1, to: 5 },
          { cardId: "night_skiff", field: "cost", from: 2, to: 1 },
        ],
      },
    },
    {
      id: "denied-zero-cost-live-s3",
      label: "Zero-cost Tide Ledger (live diagnostic Session 3 / patch.test.ts)",
      patch: {
        patchId: "denied-zero-cost",
        title: "Zero Cost Policy Test",
        rationale: "Setting tide_ledger.cost to 0 violates [1..5].",
        edits: [{ cardId: "tide_ledger", field: "cost", from: 2, to: 0 }],
      },
    },
    {
      id: "denied-engine-field-on-action",
      label: "Engine-only field coinRefund on Action card Night Skiff (patch.test.ts)",
      patch: {
        patchId: "denied-engine-on-action",
        title: "Action coinRefund",
        rationale: "Wrong card type for engine-only field.",
        edits: [{ cardId: "night_skiff", field: "coinRefund", from: 0, to: 1 }],
      },
    },
    {
      id: "denied-stale-from-value",
      label: "Stale from-value mismatch (triggersPerTurn 2 -> 1 when actual is 3)",
      patch: {
        patchId: "denied-stale-from",
        title: "Stale from value",
        rationale: "Baseline value mismatch must fail closed.",
        edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 2, to: 1 }],
      },
    },
  ];

  const programmaticPatchDenials = denialFixtures.map((f) => {
    const evalRes = evaluatePatchPolicy(f.patch, catalog);
    assert.equal(evalRes.allowed, false, `Expected ${f.id} to be denied`);
    assert.equal(evalRes.decision, "denied", `Expected ${f.id} decision=denied`);
    return {
      id: f.id,
      label: f.label,
      allowed: evalRes.allowed,
      decision: evalRes.decision,
      simulationsRun: 0,
      violations: evalRes.violations,
    };
  });

  // 7. Trial Race (duration objective preserved separately) + study guardrails
  const trialRaceStudy = demoStudy("trial-race");
  const trialRaceSummary = summarize(trialRaceStudy);
  const trialRace30001 = evaluateTrusted(trialRaceStudy, { id: "pace", from: 8, to: 10 }, 30001);
  const trialRace30201 = evaluateTrusted(trialRaceStudy, { id: "pace", from: 8, to: 10 }, 30201);
  assert.ok(trialRace30001 && trialRace30001.passed);
  assert.ok(trialRace30201 && trialRace30201.passed);

  let raceOutOfBoundsDenied = false;
  try {
    checkEdit(trialRaceStudy, { id: "pace", from: 8, to: 30 });
  } catch {
    raceOutOfBoundsDenied = true;
  }
  assert.equal(raceOutOfBoundsDenied, true);

  const onTargetStudy = structuredClone(trialRaceStudy);
  onTargetStudy.data.rows = onTargetStudy.data.rows.map((r) => ({ ...r, value: 52 }));
  const onTargetSummary = summarize(onTargetStudy);
  assert.equal(onTargetSummary.state, "on-target");
  assert.throws(() => checkEdit(onTargetStudy, { id: "pace", from: 8, to: 10 }));

  const insufficientStudy = structuredClone(trialRaceStudy);
  insufficientStudy.data.rows = insufficientStudy.data.rows.map((r) => ({ ...r, value: null }));
  const insufficientSummary = summarize(insufficientStudy);
  assert.equal(insufficientSummary.state, "insufficient");
  assert.equal(insufficientSummary.sampleCount, 0);
  assert.equal(insufficientSummary.missing, 200);
  assert.equal(insufficientSummary.mean, null);
  assert.throws(() => checkEdit(insufficientStudy, { id: "pace", from: 8, to: 10 }));

  // 8. Imported synthetic log-only study (cinder-run)
  const rawImported = JSON.parse(
    await fs.readFile(path.join(root, "examples", "duration-study.json"), "utf8"),
  );
  const importedStudy = parseStudy(rawImported);
  const importedDigest = studyDigest(importedStudy);
  const importedSummary = summarize(importedStudy);
  const importedTrustedResult = evaluateTrusted(
    importedStudy,
    { id: "wave_count", from: 8, to: 7 },
    30001,
  );
  assert.equal(importedTrustedResult, null, "Imported study must never invoke trusted simulator");
  assert.equal(importedSummary.sampleCount, 12);
  assert.equal(importedSummary.missing, 1);
  assert.equal(importedSummary.totalRows, 15);
  assert.equal(importedSummary.mean, 238);

  // 9. Observed-source Harbor Guild check (hypothesis-only, no trusted simulator)
  const harborStudy = demoStudy("harbor-guild");
  const observedHarbor = structuredClone(harborStudy);
  observedHarbor.data.source = "observed";
  const observedHarborTrusted = evaluateTrusted(
    observedHarbor,
    { id: "tide_ledger.draw", from: 1, to: 0 },
    30401,
  );
  assert.equal(observedHarborTrusted, null, "Observed-source data must not run trusted simulator");

  // 10. Non-card win/loss portability proof (arena-duel live matched holdout + direct service sensitivity checks)
  const arenaDuelStudy = demoStudy("arena-duel");
  const arenaDuelDigest = studyDigest(arenaDuelStudy);
  const arenaDuelSummary = summarize(arenaDuelStudy);
  assert.equal(arenaDuelSummary.sampleCount, 400);
  assert.equal(arenaDuelSummary.missing, 0);
  assert.equal(arenaDuelSummary.totalRows, 800);
  assert.equal(arenaDuelSummary.mean, 0.895);

  const arenaDuelPass30001 = evaluateTrusted(
    arenaDuelStudy,
    { id: "vanguard.strike_damage", from: 12, to: 10 },
    30001,
  );
  assert.ok(arenaDuelPass30001 && arenaDuelPass30001.passed);
  assert.equal(arenaDuelPass30001.sampleCountPerArm, 400);
  assert.equal(arenaDuelPass30001.before, 0.8675);
  assert.equal(arenaDuelPass30001.after, 0.4875);

  // Direct service/simulator sensitivity checks (distinct from live eve sessions)
  const arenaDuelWeak30201 = evaluateTrusted(
    arenaDuelStudy,
    { id: "vanguard.strike_damage", from: 12, to: 11 },
    30201,
  );
  assert.ok(arenaDuelWeak30201 && !arenaDuelWeak30201.passed);

  const arenaDuelOver30401 = evaluateTrusted(
    arenaDuelStudy,
    { id: "vanguard.strike_damage", from: 12, to: 9 },
    30401,
  );
  assert.ok(arenaDuelOver30401 && !arenaDuelOver30401.passed);

  const arenaDuelArmor30401 = evaluateTrusted(
    arenaDuelStudy,
    { id: "vanguard.armor", from: 2, to: 1 },
    30401,
  );
  assert.ok(arenaDuelArmor30401 && !arenaDuelArmor30401.passed);

  let arenaOutOfBoundsDenied = false;
  try {
    checkEdit(arenaDuelStudy, { id: "vanguard.strike_damage", from: 12, to: 20 });
  } catch {
    arenaOutOfBoundsDenied = true;
  }
  assert.equal(arenaOutOfBoundsDenied, true);

  const observedArena = structuredClone(arenaDuelStudy);
  observedArena.data.source = "observed";
  const observedArenaTrusted = evaluateTrusted(
    observedArena,
    { id: "vanguard.strike_damage", from: 12, to: 10 },
    30001,
  );
  assert.equal(observedArenaTrusted, null, "Observed-source arena-duel must not run trusted simulator");

  // 11. Synthetic logs-only non-card win/loss study (bastion-skirmish, marked observed -> hypothesis-only)
  const rawWinLossLogs = JSON.parse(
    await fs.readFile(path.join(root, "examples", "win-loss-logs-only.json"), "utf8"),
  );
  const winLossLogsStudy = parseStudy(rawWinLossLogs);
  const winLossLogsDigest = studyDigest(winLossLogsStudy);
  const winLossLogsSummary = summarize(winLossLogsStudy);
  const winLossLogsTrusted = evaluateTrusted(
    winLossLogsStudy,
    { id: "striker.base_damage", from: 18, to: 16 },
    30001,
  );
  assert.equal(winLossLogsTrusted, null, "Imported win/loss logs must never invoke trusted simulator");
  assert.equal(winLossLogsSummary.sampleCount, 24);
  assert.equal(winLossLogsSummary.missing, 1);
  assert.equal(winLossLogsSummary.totalRows, 27);
  assert.equal(winLossLogsSummary.mean, 0.75);
  assert.equal(winLossLogsSummary.source, "observed");

  const redactedLiveReceipts = buildRedactedLiveReceipts();

  // Cross-check live eve receipts against freshly computed same-seed deterministic rates
  const batchById = new Map(primaryMatchedBatches.map((b) => [b.id, b]));
  const b30401 = batchById.get("draw-0-batch-30401-30600")!;
  const b30001 = batchById.get("draw-0-batch-30001-30200")!;
  const b30201 = batchById.get("draw-0-batch-30201-30400")!;

  assert.equal(b30401.baselineGuilds.smuggler.wins, 719);
  assert.equal(b30401.patchedGuilds.smuggler.wins, 422);
  assert.equal(b30401.baselineSpreadPp, 61.25);
  assert.equal(b30401.patchedSpreadPp, 5.625);
  assert.equal(b30401.currentGate.passedCount, 8);
  assert.equal(b30401.currentGate.totalChecks, 8);

  const r30401 = redactedLiveReceipts.find((r) => r.id === "live-harbor-current-policy-30401-30600")!;
  assert.equal(r30401.studyDigest, studyDigest(harborStudy));
  assert.equal(r30401.beforeMean, b30401.baselineGuilds.smuggler.mean);
  assert.equal(r30401.afterMean, b30401.patchedGuilds.smuggler.mean);
  assert.equal(r30401.sampleCountPerArm, b30401.matchesPerArm);
  assert.equal(r30401.targetGroupSampleCountPerArm, b30401.appearancesPerGuildPerArm);

  const r30001 = redactedLiveReceipts.find((r) => r.id === "live-harbor-older-gate-30001-30200")!;
  assert.equal(r30001.beforeMean, b30001.baselineGuilds.smuggler.mean);
  assert.equal(r30001.afterMean, b30001.patchedGuilds.smuggler.mean);
  assert.equal(r30001.sampleCountPerArm, b30001.matchesPerArm);
  assert.equal(r30001.targetGroupSampleCountPerArm, b30001.appearancesPerGuildPerArm);

  const r30201 = redactedLiveReceipts.find((r) => r.id === "live-harbor-older-gate-30201-30400")!;
  assert.equal(r30201.beforeMean, b30201.baselineGuilds.smuggler.mean);
  assert.equal(r30201.afterMean, b30201.patchedGuilds.smuggler.mean);
  assert.equal(r30201.sampleCountPerArm, b30201.matchesPerArm);
  assert.equal(r30201.targetGroupSampleCountPerArm, b30201.appearancesPerGuildPerArm);

  const liveRaceDigest = studyDigest(trialRaceStudy);
  const rRace1 = redactedLiveReceipts.find((r) => r.id === "live-race-30001-30200")!;
  assert.equal(rRace1.studyDigest, liveRaceDigest);
  assert.ok(Math.abs(rRace1.beforeMean! - trialRace30001.before) < 1e-5);
  assert.ok(Math.abs(rRace1.afterMean! - trialRace30001.after) < 1e-5);

  const rRace2 = redactedLiveReceipts.find((r) => r.id === "live-race-30201-30400")!;
  assert.equal(rRace2.studyDigest, liveRaceDigest);
  assert.ok(Math.abs(rRace2.beforeMean! - trialRace30201.before) < 1e-5);
  assert.ok(Math.abs(rRace2.afterMean! - trialRace30201.after) < 1e-5);

  for (const deniedId of ["live-race-denied-1", "live-race-denied-2"] as const) {
    const rDenied = redactedLiveReceipts.find((r) => r.id === deniedId)!;
    assert.equal(rDenied.studyDigest, liveRaceDigest);
    assert.equal(rDenied.beforeMean, null);
    assert.equal(rDenied.afterMean, null);
  }

  for (const cinderId of ["live-import-cinder-run-1", "live-import-cinder-run-2"] as const) {
    const rCinder = redactedLiveReceipts.find((r) => r.id === cinderId)!;
    assert.equal(rCinder.studyDigest, importedDigest);
    assert.equal(rCinder.beforeMean, importedSummary.mean);
    assert.equal(rCinder.missingCount, importedSummary.missing);
    assert.equal(rCinder.afterMean, null);
  }

  const rArena = redactedLiveReceipts.find((r) => r.id === "live-arena-duel-30001-30200")!;
  assert.equal(rArena.studyDigest, arenaDuelDigest);
  assert.equal(rArena.beforeMean, arenaDuelPass30001.before);
  assert.equal(rArena.afterMean, arenaDuelPass30001.after);
  assert.equal(rArena.sampleCountPerArm, arenaDuelPass30001.sampleCountPerArm);
  assert.equal(rArena.targetGroupSampleCountPerArm, arenaDuelPass30001.sampleCountPerArm);

  const rBastion = redactedLiveReceipts.find((r) => r.id === "live-import-bastion-skirmish-logs")!;
  assert.equal(rBastion.studyDigest, winLossLogsDigest);
  assert.equal(rBastion.beforeMean, winLossLogsSummary.mean);
  assert.equal(rBastion.missingCount, winLossLogsSummary.missing);
  assert.equal(rBastion.afterMean, null);

  // Verify reservationLedger scopeDigests match sha256(JSON.stringify([gameId, rulesVersion])) and current studyDigests
  const reservationLedger = buildReservationLedger();
  for (const scope of reservationLedger.scopes) {
    const expectedScopeDigest = crypto
      .createHash("sha256")
      .update(JSON.stringify([scope.gameId, scope.rulesVersion]))
      .digest("hex");
    assert.equal(scope.scopeDigest, expectedScopeDigest, `Scope digest mismatch for ${scope.gameId}`);
  }
  const harborLedger = reservationLedger.scopes.find((s) => s.gameId === "harbor-guild")!;
  assert.equal(harborLedger.slots[2]!.studyDigest, studyDigest(harborStudy));
  const raceLedger = reservationLedger.scopes.find((s) => s.gameId === "trial-race")!;
  assert.equal(raceLedger.slots[0]!.studyDigest, liveRaceDigest);
  assert.equal(raceLedger.slots[1]!.studyDigest, liveRaceDigest);
  const arenaLedger = reservationLedger.scopes.find((s) => s.gameId === "arena-duel")!;
  assert.equal(arenaLedger.slots[0]!.studyDigest, arenaDuelDigest);

  return {
    schemaVersion: 1,
    generatedBy: "scripts/reproduce-balance-record.ts",
    rulesVersion: catalog.version,
    checksums,
    harborStudyDigestCurrent: studyDigest(harborStudy),
    trialRaceStudyDigest: studyDigest(trialRaceStudy),
    cinderRunStudyDigest: importedDigest,
    arenaDuelStudyDigest: arenaDuelDigest,
    bastionSkirmishStudyDigest: winLossLogsDigest,
    policies: {
      archivedPrintEdition: {
        name: "archived_42_58_guild_36_64_matchup",
        ...ARCHIVED_PRINT_GATE,
        note: "Older gate that produced the archived PDF/CSV on seeds 20001-20200. Blocked from generating new exports under current code.",
      },
      current: {
        name: "current_45_55_all_guilds_and_matchups",
        ...CURRENT_POLICY_GATE,
        note: "Unrounded inclusive 45-55% gate for every guild and every individual matchup plus unchanged stalemate guardrails (8 checks total).",
      },
      patchGuardrails: PATCH_POLICY_LIMITS,
    },
    botAndStatisticalScope: {
      botPolicies: ["greedy-tempo", "engine-first"],
      botPolicyAssignment: "odd seeds = greedy-tempo, even seeds = engine-first",
      sideSwapping: "every seed runs both seat orders (Deck A as P1 and Deck B as P1) with identical shuffles across baseline and patched arms",
      standard200SeedCounts: {
        seeds: 200,
        matchupPairs: 3,
        seatOrders: 2,
        matchesPerArm: 1200,
        appearancesPerGuildPerArm: 800,
        matchesPerMatchupPerArm: 400,
      },
      bootstrapResamples: 1000,
      confidenceIntervalNote:
        "Seed-paired bootstrap 95% confidence intervals describe sampling uncertainty over paired seed units; gate passage is determined by unrounded mean rates, not CIs.",
      policyCaveat: BOT_POLICY_CAVEAT,
      baselineDecision:
        "Keep baseline unchanged. Across four matched 200-seed batches of tide_ledger.draw 1 -> 0, the newest holdout (30401-30600) passed 8/8 while three earlier batches missed at least one current 45-55% check. No new print edition was issued.",
    },
    headlineSummary: {
      holdoutSeeds: [30401, 30600],
      edit: "tide_ledger.draw: 1 -> 0 (+2 Coin refund and 3x/turn retained)",
      smugglerWinsBefore: b30401.baselineGuilds.smuggler.wins,
      smugglerWinsAfter: b30401.patchedGuilds.smuggler.wins,
      smugglerAppearancesPerArm: b30401.appearancesPerGuildPerArm,
      smugglerRateBefore: b30401.baselineGuilds.smuggler.mean,
      smugglerRateAfter: b30401.patchedGuilds.smuggler.mean,
      spreadBeforePp: b30401.baselineSpreadPp,
      spreadAfterPp: b30401.patchedSpreadPp,
      freshChecksPassed: `${b30401.currentGate.passedCount}/${b30401.currentGate.totalChecks}`,
      priorBatchesFailedUnderCurrentPolicy: primaryMatchedBatches
        .slice(0, 3)
        .filter((b) => !b.currentGate.passed).length,
      priorBatchesTotal: 3,
      approver: "automated test driver (prescribed edit payload and supplied approval, not a human)",
    },
    discoveryCohorts,
    primaryMatchedBatches,
    additionalDrawSplits,
    failedCandidates,
    alternateCapSensitivity,
    deniedAndUnmeasured: {
      programmaticPatchDenials,
      studyGuardrailChecks: {
        trialRaceOutOfBoundsPace30Denied: raceOutOfBoundsDenied,
        onTargetStudyAbstains: onTargetSummary.state === "on-target",
        insufficientAllMissingNullStudyAbstains:
          insufficientSummary.state === "insufficient" &&
          insufficientSummary.sampleCount === 0 &&
          insufficientSummary.missing === 200 &&
          insufficientSummary.mean === null,
        observedSourceHarborNoTrustedSimulator: observedHarborTrusted === null,
        arenaDuelOutOfBoundsStrike20Denied: arenaOutOfBoundsDenied,
        observedSourceArenaNoTrustedSimulator: observedArenaTrusted === null,
      },
      explicitDriverDenialsCount: redactedLiveReceipts.filter((r) => r.decision === "deny").length,
      explicitLegacySession2CostDenial: "tide_ledger.cost: 2 -> 3 paused for approval and denied by automated test driver (0 validation simulations run).",
      hypothesisOnlyImportedCount: redactedLiveReceipts.filter((r) => r.outcomeState === "hypothesis-only").length,
    },
    portabilityStudies: {
      trialRace: {
        gameId: "trial-race",
        rulesVersion: "baseline",
        objective: "mean race finish time in seconds (preserved separately from win/loss studies)",
        targetSeconds: trialRaceStudy.profile.metric.target,
        discovery1to200: {
          courses: trialRaceSummary.sampleCount,
          missing: trialRaceSummary.missing,
          baselineMeanSeconds: roundNum(trialRaceSummary.mean!, 6),
        },
        holdout30001to30200: {
          edit: "pace: 8 -> 10",
          coursesPerArm: trialRace30001.sampleCountPerArm,
          beforeSeconds: roundNum(trialRace30001.before, 6),
          afterSeconds: roundNum(trialRace30001.after, 6),
          passed: trialRace30001.passed,
        },
        holdout30201to30400: {
          edit: "pace: 8 -> 10",
          coursesPerArm: trialRace30201.sampleCountPerArm,
          beforeSeconds: roundNum(trialRace30201.before, 6),
          afterSeconds: roundNum(trialRace30201.after, 6),
          passed: trialRace30201.passed,
        },
      },
      importedSyntheticLogs: {
        file: "examples/duration-study.json",
        gameId: importedStudy.profile.gameId,
        rulesVersion: importedStudy.profile.rulesVersion,
        studyDigest: importedDigest,
        targetGroup: importedSummary.group,
        targetRangeSeconds: importedSummary.target,
        totalRows: importedSummary.totalRows,
        targetGroupFiniteRows: importedSummary.sampleCount,
        targetGroupMissingNullRows: importedSummary.missing,
        otherGroupRows: importedSummary.totalRows - importedSummary.sampleCount - importedSummary.missing,
        measuredMeanSeconds: importedSummary.mean,
        trustedSimulatorAvailable: false,
        outcomeState: "hypothesis-only",
        note: "Missing (null) observation is counted separately from 0. Without a trusted simulator, approving wave_count 8 -> 7 records a hypothesis only, with no causal claim.",
      },
      nonCardWinLossProof: {
        status: "verified",
        trustedSimulatorDemo: {
          gameId: "arena-duel",
          rulesVersion: "1.0.0",
          studyDigest: arenaDuelDigest,
          genreAndMechanics: "Deterministic 1v1 tactical skirmish (Vanguard vs Ranger, initiative-swapped matched worlds, zero cards/decks/economy; local source-registered adapter, not a universal simulator or second public game).",
          targetGroup: arenaDuelSummary.group,
          targetRange: arenaDuelSummary.target,
          discovery1to200: {
            seeds: [1, 200],
            duels: arenaDuelSummary.sampleCount,
            vanguardWins: Math.round(arenaDuelSummary.mean! * arenaDuelSummary.sampleCount),
            vanguardWinRate: arenaDuelSummary.mean,
            missing: arenaDuelSummary.missing,
            totalRows: arenaDuelSummary.totalRows,
          },
          liveEveHoldout30001to30200: {
            evidenceClass: "live_eve_session",
            driver: "automated test driver, not a human",
            liveWritePerformed: false,
            seeds: [30001, 30200],
            reservationSlot: 0,
            edit: "vanguard.strike_damage: 12 -> 10",
            duelsPerArm: arenaDuelPass30001.sampleCountPerArm,
            vanguardWinsBefore: Math.round(arenaDuelPass30001.before * arenaDuelPass30001.sampleCountPerArm),
            vanguardRateBefore: arenaDuelPass30001.before,
            vanguardWinsAfter: Math.round(arenaDuelPass30001.after * arenaDuelPass30001.sampleCountPerArm),
            vanguardRateAfter: arenaDuelPass30001.after,
            rangerRateBefore: roundNum(1 - arenaDuelPass30001.before, 6),
            rangerRateAfter: roundNum(1 - arenaDuelPass30001.after, 6),
            pairedShiftPp: roundNum((arenaDuelPass30001.after - arenaDuelPass30001.before) * 100, 2),
            passed: arenaDuelPass30001.passed,
            outcomeState: "validated",
          },
          directServiceSensitivityChecks: [
            {
              evidenceClass: "direct_service_sensitivity_test",
              label: "Insufficient nerf (strike_damage 12 -> 11)",
              seeds: [30201, 30400],
              duelsPerArm: arenaDuelWeak30201.sampleCountPerArm,
              vanguardWinsBefore: Math.round(arenaDuelWeak30201.before * arenaDuelWeak30201.sampleCountPerArm),
              vanguardRateBefore: arenaDuelWeak30201.before,
              vanguardWinsAfter: Math.round(arenaDuelWeak30201.after * arenaDuelWeak30201.sampleCountPerArm),
              vanguardRateAfter: arenaDuelWeak30201.after,
              passed: arenaDuelWeak30201.passed,
            },
            {
              evidenceClass: "direct_service_sensitivity_test",
              label: "Over-nerf (strike_damage 12 -> 9)",
              seeds: [30401, 30600],
              duelsPerArm: arenaDuelOver30401.sampleCountPerArm,
              vanguardWinsBefore: Math.round(arenaDuelOver30401.before * arenaDuelOver30401.sampleCountPerArm),
              vanguardRateBefore: arenaDuelOver30401.before,
              vanguardWinsAfter: Math.round(arenaDuelOver30401.after * arenaDuelOver30401.sampleCountPerArm),
              vanguardRateAfter: arenaDuelOver30401.after,
              passed: arenaDuelOver30401.passed,
            },
            {
              evidenceClass: "direct_service_sensitivity_test",
              label: "Secondary tunable insufficient (vanguard.armor 2 -> 1)",
              seeds: [30401, 30600],
              duelsPerArm: arenaDuelArmor30401.sampleCountPerArm,
              vanguardWinsBefore: Math.round(arenaDuelArmor30401.before * arenaDuelArmor30401.sampleCountPerArm),
              vanguardRateBefore: arenaDuelArmor30401.before,
              vanguardWinsAfter: Math.round(arenaDuelArmor30401.after * arenaDuelArmor30401.sampleCountPerArm),
              vanguardRateAfter: arenaDuelArmor30401.after,
              passed: arenaDuelArmor30401.passed,
            },
          ],
        },
        syntheticLogsOnlyContrast: {
          file: "examples/win-loss-logs-only.json",
          gameId: winLossLogsStudy.profile.gameId,
          rulesVersion: winLossLogsStudy.profile.rulesVersion,
          studyDigest: winLossLogsDigest,
          sourceFlag: winLossLogsSummary.source,
          syntheticDataCaveat: "Synthetic logs-only example marked source='observed' to test historical-only handling; not real human playtest data.",
          targetGroup: winLossLogsSummary.group,
          targetRange: winLossLogsSummary.target,
          totalRows: winLossLogsSummary.totalRows,
          targetGroupFiniteRows: winLossLogsSummary.sampleCount,
          targetGroupFiniteWins: Math.round(winLossLogsSummary.mean! * winLossLogsSummary.sampleCount),
          targetGroupWinRate: winLossLogsSummary.mean,
          targetGroupMissingNullRows: winLossLogsSummary.missing,
          otherGroupRows: winLossLogsSummary.totalRows - winLossLogsSummary.sampleCount - winLossLogsSummary.missing,
          proposedEdit: "striker.base_damage: 18 -> 16",
          trustedSimulatorAvailable: false,
          outcomeState: "hypothesis-only",
          trial: null,
          note: "Supplying win/loss logs alone does not create a simulator. Approving striker.base_damage 18 -> 16 records a hypothesis only (trial: null, zero holdouts reserved).",
        },
        limitsNote: "Arena Duel verifies that the same eve inspect -> approval -> matched-holdout workflow transfers to a non-card win/loss game when a deterministic source-registered simulator exists. It does not imply an untested universal simulator or human play balance.",
      },
    },
    frozenVsRecomputedBoundary: {
      recomputedFromLocalSource: [
        "Frozen Harbor Guild v1.0.0 core SHA-256 and archived sample export SHA-256s",
        "All 2 Harbor discovery cohorts, 4 primary draw-0 batches, 4 extra draw-0 splits, 5 failed refund candidates, 4 alternate-cap splits, and 4 programmatic patch denials",
        "Trial Race discovery & 2 matched holdouts (30001-30200, 30201-30400), Arena Duel discovery, matched holdout (30001-30200) & 3 direct service sensitivity checks, and both synthetic log-only fixtures (examples/duration-study.json, examples/win-loss-logs-only.json)",
        "Study digests, holdout scopeDigests, and numeric before/after/missing cross-checks against the frozen live receipts (exact for Harbor, Arena Duel, Cinder Run, and Bastion Skirmish; within 1e-5 s for 6-decimal Trial Race receipts)",
        "Markdown table cell consistency & hygiene checks for README.md and docs/balance-record.md in --verify mode",
      ],
      frozenLocalLoopbackProvenance: [
        "Redacted session ID prefixes, approval receipt digests, driver/decision logs, denied-session records, legacy 3-session diagnostic summary, and holdout reservation UTC timestamps in reservationLedger (stored locally in gitignored .eve / .playtestforge-data/holdouts/ and not re-executable from a clean checkout without a local model server)",
      ],
    },
    reservationLedger,
    redactedLiveReceipts,
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmtPct(v: number, digits = 2): string {
  return `${(v * 100).toFixed(digits)}%`;
}

function renderBeforeAfterSvg(record: Awaited<ReturnType<typeof computeRecord>>): string {
  const b30401 = record.primaryMatchedBatches.find((b) => b.id === "draw-0-batch-30401-30600")!;
  const plotLeft = 228;
  const plotWidth = 336;
  const xFor = (rate: number) => +(plotLeft + rate * plotWidth).toFixed(1);

  const rows: Array<{
    label: string;
    sublabel: string;
    before: number;
    after: number;
    y: number;
    isControl?: boolean;
  }> = [
    {
      label: "Smuggler",
      sublabel: "800 games/arm",
      before: b30401.baselineGuilds.smuggler.mean,
      after: b30401.patchedGuilds.smuggler.mean,
      y: 274,
    },
    {
      label: "Merchant",
      sublabel: "800 games/arm",
      before: b30401.baselineGuilds.merchant.mean,
      after: b30401.patchedGuilds.merchant.mean,
      y: 320,
    },
    {
      label: "Dockwarden",
      sublabel: "800 games/arm",
      before: b30401.baselineGuilds.dockwarden.mean,
      after: b30401.patchedGuilds.dockwarden.mean,
      y: 366,
    },
    {
      label: "Smuggler vs Merchant",
      sublabel: "400 games/arm",
      before: b30401.matchups[0]!.baselineWinRate,
      after: b30401.matchups[0]!.patchedWinRate,
      y: 438,
    },
    {
      label: "Smuggler vs Dockwarden",
      sublabel: "400 games/arm",
      before: b30401.matchups[1]!.baselineWinRate,
      after: b30401.matchups[1]!.patchedWinRate,
      y: 484,
    },
    {
      label: "Merchant vs Dockwarden",
      sublabel: "400 games · control",
      before: b30401.matchups[2]!.baselineWinRate,
      after: b30401.matchups[2]!.patchedWinRate,
      y: 530,
      isControl: true,
    },
  ];

  const bandX = xFor(0.45);
  const bandW = +(xFor(0.55) - bandX).toFixed(1);
  const midX = xFor(0.5);

  const rowMarkup = rows
    .map((r) => {
      const x1 = xFor(r.before);
      const x2 = xFor(r.after);
      const lineStroke = r.isControl ? "#38bdf8" : r.after < r.before ? "#fb7185" : "#34d399";
      const valText = `${fmtPct(r.before, 1)} -> ${fmtPct(r.after, 1)}`;
      const deltaPp = (r.after - r.before) * 100;
      const deltaText = r.isControl
        ? "0.0 pp (control)"
        : `${deltaPp >= 0 ? "+" : ""}${deltaPp.toFixed(1)} pp`;
      return `
    <g>
      <text x="44" y="${r.y - 2}" fill="#f1f5f9" font-size="13" font-weight="600">${escapeXml(r.label)}</text>
      <text x="44" y="${r.y + 13}" fill="#64748b" font-size="10.5">${escapeXml(r.sublabel)}</text>
      <line x1="${plotLeft}" y1="${r.y}" x2="${plotLeft + plotWidth}" y2="${r.y}" stroke="#1e293b" stroke-width="1.5" />
      ${
        r.isControl
          ? `<circle cx="${x2}" cy="${r.y}" r="6" fill="#0b1220" stroke="#38bdf8" stroke-width="2.5" />`
          : `<line x1="${x1}" y1="${r.y}" x2="${x2}" y2="${r.y}" stroke="${lineStroke}" stroke-width="3" stroke-linecap="round" opacity="0.85" />
      <circle cx="${x1}" cy="${r.y}" r="5.5" fill="#0b1220" stroke="#fb7185" stroke-width="2.5" />
      <circle cx="${x2}" cy="${r.y}" r="6" fill="#34d399" stroke="#064e3b" stroke-width="1.5" />`
      }
      <text x="576" y="${r.y - 2}" fill="#e2e8f0" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600">${escapeXml(valText)}</text>
      <text x="576" y="${r.y + 13}" fill="${r.isControl ? "#38bdf8" : "#94a3b8"}" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(deltaText)}</text>
    </g>`;
    })
    .join("");

  const batchCards = record.primaryMatchedBatches
    .map((b, idx) => {
      const y = 238 + idx * 84;
      const isPass = b.currentGate.passed;
      const badgeBg = isPass ? "#064e3b" : b.currentGate.passedCount <= 3 ? "#4c0519" : "#451a03";
      const badgeFg = isPass ? "#34d399" : b.currentGate.passedCount <= 3 ? "#fb7185" : "#fbbf24";
      const borderCol = isPass ? "#10b981" : "#1e293b";
      const tag =
        b.startSeed === 20001
          ? "Seeds 20001-20200 · Archived print recheck"
          : b.startSeed === 30001
            ? "Seeds 30001-30200 · Live eve slot 0 recheck"
            : b.startSeed === 30201
              ? "Seeds 30201-30400 · Live eve slot 1 recheck"
              : "Seeds 30401-30600 · Fresh eve holdout slot 2";
      const guildLine = `Smug ${fmtPct(b.patchedGuilds.smuggler.mean, 1)} · Merch ${fmtPct(b.patchedGuilds.merchant.mean, 1)} · Dock ${fmtPct(b.patchedGuilds.dockwarden.mean, 1)}`;
      const detailLine = isPass
        ? `Matchups: S-M ${fmtPct(b.matchups[0]!.patchedWinRate, 2)} · S-D ${fmtPct(b.matchups[1]!.patchedWinRate, 2)} · M-D ${fmtPct(b.matchups[2]!.patchedWinRate, 2)}`
        : b.currentGate.failedCheckIds.length === 1
          ? `Miss (1/8 failed): S-M ${fmtPct(b.matchups[0]!.patchedWinRate, 2)} (<45%) · Passed older gate`
          : `5/8 failed: S-M ${fmtPct(b.matchups[0]!.patchedWinRate, 2)}, S-D ${fmtPct(b.matchups[1]!.patchedWinRate, 2)}, all 3 guilds out`;
      const badgeLabel = isPass
        ? `${b.currentGate.passedCount}/${b.currentGate.totalChecks} passed`
        : `${b.currentGate.passedCount}/${b.currentGate.totalChecks} ok · FAIL`;
      return `
    <g>
      <rect x="726" y="${y}" width="386" height="74" rx="10" fill="#0f172a" stroke="${borderCol}" stroke-width="${isPass ? 1.5 : 1}" />
      <text x="740" y="${y + 22}" fill="#f8fafc" font-size="11.5" font-weight="600">${escapeXml(tag)}</text>
      <rect x="1004" y="${y + 9}" width="98" height="20" rx="10" fill="${badgeBg}" />
      <text x="1053" y="${y + 23}" fill="${badgeFg}" font-size="10.2" font-weight="700" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(badgeLabel)}</text>
      <text x="740" y="${y + 43}" fill="#cbd5e1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(guildLine)}</text>
      <text x="740" y="${y + 61}" fill="${isPass ? "#34d399" : "#94a3b8"}" font-size="10.8">${escapeXml(detailLine)}</text>
    </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1160 636" width="1160" height="636" role="img" aria-labelledby="ptf-title ptf-desc">
  <title id="ptf-title">Harbor Guild Before vs. After Balance Record (Tide Ledger draw 1 to 0)</title>
  <desc id="ptf-desc">Matched simulated holdout 30401-30600 comparing baseline Tide Ledger draw 1 against draw 0 across 1,200 matches per arm: Smuggler drops from 719 to 422 of 800 appearances (89.875% to 52.750%), guild spread narrows from 61.25 to 5.625 percentage points, passing 8 of 8 current 45-55% checks while three earlier matched batches failed at least one current check.</desc>
  <rect x="1" y="1" width="1158" height="634" rx="16" fill="#0b1220" stroke="#1e293b" stroke-width="2" />

  <!-- Header -->
  <text x="28" y="34" fill="#38bdf8" font-size="11" font-weight="700" letter-spacing="1.2" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">PLAYTESTFORGE · HARBOR GUILD v1.0.0 · SIMULATED BOT BENCHMARK</text>
  <text x="28" y="62" fill="#f8fafc" font-size="22" font-weight="700" font-family="system-ui, -apple-system, Segoe UI, sans-serif">Tide Ledger Bonus Draw (1 -&gt; 0): Before vs. After</text>
  <text x="28" y="84" fill="#94a3b8" font-size="12.5" font-family="system-ui, -apple-system, Segoe UI, sans-serif">Matched seeds 30401-30600 · 1,200 matches/arm · 800/guild · 400/matchup · Greedy-Tempo &amp; Engine-First bots · Not human play</text>

  <!-- KPI Summary Strip -->
  <g font-family="system-ui, -apple-system, Segoe UI, sans-serif">
    <rect x="28" y="100" width="356" height="58" rx="10" fill="#0f172a" stroke="#1e293b" />
    <text x="44" y="119" fill="#94a3b8" font-size="10.5" font-weight="600" letter-spacing="0.6">SMUGGLER WINS (MATCHED 30401-30600)</text>
    <text x="44" y="143" fill="#34d399" font-size="18" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">719 -&gt; 422 / 800</text>
    <text x="234" y="143" fill="#cbd5e1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">(89.9% -&gt; 52.8%)</text>

    <rect x="402" y="100" width="356" height="58" rx="10" fill="#0f172a" stroke="#1e293b" />
    <text x="418" y="119" fill="#94a3b8" font-size="10.5" font-weight="600" letter-spacing="0.6">STRONGEST TO WEAKEST GUILD SPREAD</text>
    <text x="418" y="143" fill="#38bdf8" font-size="18" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">61.25 -&gt; 5.625 pp</text>
    <text x="614" y="143" fill="#cbd5e1" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">47.1%-52.8%</text>

    <rect x="776" y="100" width="356" height="58" rx="10" fill="#0f172a" stroke="#1e293b" />
    <text x="792" y="119" fill="#94a3b8" font-size="10.5" font-weight="600" letter-spacing="0.6">CURRENT 45-55% GATE (4 MATCHED BATCHES)</text>
    <text x="792" y="143" fill="#fbbf24" font-size="18" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">8/8 fresh · 3 prior failed</text>
  </g>

  <!-- Left Panel: Dumbbell Before vs After -->
  <g font-family="system-ui, -apple-system, Segoe UI, sans-serif">
    <rect x="28" y="174" width="662" height="404" rx="12" fill="#0f172a" stroke="#1e293b" />
    <text x="44" y="200" fill="#f8fafc" font-size="14.5" font-weight="700">Matched Holdout 30401-30600: All 3 Guilds &amp; 3 Matchups</text>

    <!-- Legend -->
    <circle cx="50" cy="220" r="4.5" fill="#0b1220" stroke="#fb7185" stroke-width="2" />
    <text x="62" y="224" fill="#cbd5e1" font-size="11">Baseline (draw=1)</text>
    <circle cx="176" cy="220" r="5" fill="#34d399" />
    <text x="188" y="224" fill="#cbd5e1" font-size="11">Candidate (draw=0, +2c kept)</text>
    <rect x="356" y="213" width="14" height="12" rx="2" fill="#10b981" opacity="0.28" stroke="#34d399" stroke-width="1" />
    <text x="377" y="224" fill="#cbd5e1" font-size="11">Current 45-55% gate band</text>

    <!-- Target Band 45-55% -->
    <rect x="${bandX}" y="242" width="${bandW}" height="314" fill="#10b981" opacity="0.16" />
    <line x1="${bandX}" y1="242" x2="${bandX}" y2="556" stroke="#34d399" stroke-width="1" stroke-dasharray="3 3" opacity="0.7" />
    <line x1="${midX}" y1="242" x2="${midX}" y2="556" stroke="#64748b" stroke-width="1" opacity="0.5" />
    <line x1="${xFor(0.55)}" y1="242" x2="${xFor(0.55)}" y2="556" stroke="#34d399" stroke-width="1" stroke-dasharray="3 3" opacity="0.7" />

    <!-- Grid ticks -->
    <line x1="${xFor(0)}" y1="242" x2="${xFor(0)}" y2="556" stroke="#1e293b" stroke-width="1" />
    <line x1="${xFor(0.25)}" y1="242" x2="${xFor(0.25)}" y2="556" stroke="#1e293b" stroke-width="1" stroke-dasharray="2 4" />
    <line x1="${xFor(0.75)}" y1="242" x2="${xFor(0.75)}" y2="556" stroke="#1e293b" stroke-width="1" stroke-dasharray="2 4" />
    <line x1="${xFor(1)}" y1="242" x2="${xFor(1)}" y2="556" stroke="#1e293b" stroke-width="1" />

    <text x="44" y="254" fill="#38bdf8" font-size="10" font-weight="700" letter-spacing="0.8">GUILD WIN RATES</text>
    <text x="${xFor(0)}" y="254" fill="#64748b" font-size="10" text-anchor="middle">0%</text>
    <text x="${xFor(0.25)}" y="254" fill="#64748b" font-size="10" text-anchor="middle">25%</text>
    <text x="${midX}" y="254" fill="#34d399" font-size="10" font-weight="700" text-anchor="middle">45-55%</text>
    <text x="${xFor(0.75)}" y="254" fill="#64748b" font-size="10" text-anchor="middle">75%</text>
    <text x="${xFor(1)}" y="254" fill="#64748b" font-size="10" text-anchor="middle">100%</text>

    <!-- Divider between guilds and matchups -->
    <line x1="44" y1="398" x2="674" y2="398" stroke="#1e293b" stroke-width="1" />
    <text x="44" y="416" fill="#38bdf8" font-size="10" font-weight="700" letter-spacing="0.8">HEAD-TO-HEAD MATCHUPS (FIRST GUILD WIN RATE)</text>

    ${rowMarkup}
  </g>

  <!-- Right Panel: 4 Matched Batches Consistency -->
  <g font-family="system-ui, -apple-system, Segoe UI, sans-serif">
    <rect x="708" y="174" width="424" height="404" rx="12" fill="#0f172a" stroke="#1e293b" />
    <text x="726" y="200" fill="#f8fafc" font-size="14.5" font-weight="700">Consistency Limit Across 4 Matched Batches</text>
    <text x="726" y="220" fill="#94a3b8" font-size="11">Same draw 1 -&gt; 0 edit · 1,200 matches/arm · Keep baseline</text>
    ${batchCards}
  </g>

  <!-- Footer -->
  <text x="28" y="608" fill="#64748b" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">Reproduce locally (zero secrets): node scripts/reproduce-balance-record.ts --verify · Core SHA-256: ${record.checksums.coreSha256.slice(0, 12)}</text>
  <text x="1132" y="608" fill="#64748b" font-size="11" text-anchor="end" font-family="system-ui, -apple-system, Segoe UI, sans-serif">Baseline unchanged · Archived PDF/CSV = older 42-58% edition · Automated driver approval</text>
</svg>
`;
}

function fmtSignedPp(v: number): string {
  const pp = (v * 100).toFixed(2);
  return v > 0 ? `+${pp}` : pp;
}

async function verifyMarkdownDocs(
  root: string,
  record: Awaited<ReturnType<typeof computeRecord>>,
  serializedJson: string,
): Promise<void> {
  const readme = await fs.readFile(path.join(root, "README.md"), "utf8");
  const balanceMd = await fs.readFile(path.join(root, "docs", "balance-record.md"), "utf8");

  const b30401 = record.primaryMatchedBatches.find((b) => b.id === "draw-0-batch-30401-30600")!;
  const smugCi = `[${fmtSignedPp(b30401.guildDeltas.smuggler.lower95)}, ${fmtSignedPp(b30401.guildDeltas.smuggler.upper95)}]`;
  const merchCi = `[${fmtSignedPp(b30401.guildDeltas.merchant.lower95)}, ${fmtSignedPp(b30401.guildDeltas.merchant.upper95)}]`;
  const dockCi = `[${fmtSignedPp(b30401.guildDeltas.dockwarden.lower95)}, ${fmtSignedPp(b30401.guildDeltas.dockwarden.upper95)}]`;
  const smCi = `[${fmtSignedPp(b30401.matchups[0]!.deltaLower95)}, ${fmtSignedPp(b30401.matchups[0]!.deltaUpper95)}]`;
  const sdCi = `[${fmtSignedPp(b30401.matchups[1]!.deltaLower95)}, ${fmtSignedPp(b30401.matchups[1]!.deltaUpper95)}]`;
  const mdCi = `[${fmtSignedPp(b30401.matchups[2]!.deltaLower95)}, ${fmtSignedPp(b30401.matchups[2]!.deltaUpper95)}]`;

  const arenaLive = record.portabilityStudies.nonCardWinLossProof.trustedSimulatorDemo.liveEveHoldout30001to30200;
  const arenaSens = record.portabilityStudies.nonCardWinLossProof.trustedSimulatorDemo.directServiceSensitivityChecks;
  const bastion = record.portabilityStudies.nonCardWinLossProof.syntheticLogsOnlyContrast;

  const mustAppearInBoth = [
    smugCi,
    merchCi,
    dockCi,
    smCi,
    sdCi,
    mdCi,
    `${b30401.baselineGuilds.smuggler.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${b30401.patchedGuilds.smuggler.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${b30401.baselineGuilds.merchant.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${b30401.patchedGuilds.merchant.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${b30401.baselineGuilds.dockwarden.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${b30401.patchedGuilds.dockwarden.wins} / ${b30401.appearancesPerGuildPerArm}`,
    `${arenaLive.vanguardWinsBefore}/${arenaLive.duelsPerArm}`,
    `${arenaLive.vanguardWinsAfter}/${arenaLive.duelsPerArm}`,
    `${(arenaLive.vanguardRateBefore * 100).toFixed(2)}%`,
    `${(arenaLive.vanguardRateAfter * 100).toFixed(2)}%`,
    ...arenaSens.flatMap((s) => [`${s.vanguardWinsAfter}/${s.duelsPerArm}`, `${(s.vanguardRateAfter * 100).toFixed(2)}%`]),
    `${bastion.targetGroupFiniteWins}/${bastion.targetGroupFiniteRows}`,
    `${(bastion.targetGroupWinRate! * 100).toFixed(2)}%`,
  ];

  for (const [name, content] of [
    ["README.md", readme],
    ["docs/balance-record.md", balanceMd],
  ] as const) {
    for (const token of mustAppearInBoth) {
      assert.ok(content.includes(token), `${name} is missing live-computed value ${JSON.stringify(token)}`);
    }
  }

  // Hygiene check: no private paths, local home dirs, temp paths, or unredacted 26-char session IDs
  const forbiddenPatterns: Array<[string, RegExp]> = [
    ["private ledger path", /ledger\/evidence\//],
    ["private handoff reference", /\b[a-z-]+-handoff\.md\b/],
    ["local home path", /\/(?:home|Users)\/[a-z0-9._-]+\//i],
    ["temp directory path", /\/tmp\//],
    ["unredacted session ID", /session_01M9[A-Z0-9]{20,}/],
  ];
  for (const [name, content] of [
    ["README.md", readme],
    ["docs/balance-record.md", balanceMd],
    ["docs/balance-record.json", serializedJson],
  ] as const) {
    for (const [label, re] of forbiddenPatterns) {
      assert.equal(re.test(content), false, `${name} contains forbidden ${label}`);
    }
  }
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const writeMode = args.has("--write");
  const root = process.cwd();
  const jsonPath = path.join(root, "docs", "balance-record.json");
  const svgPath = path.join(root, "docs", "balance-record-before-after.svg");

  const record = await computeRecord(root);
  const serializedJson = JSON.stringify(record, null, 2) + "\n";
  const serializedSvg = renderBeforeAfterSvg(record);

  if (writeMode) {
    await fs.mkdir(path.join(root, "docs"), { recursive: true });
    await fs.writeFile(jsonPath, serializedJson, "utf8");
    await fs.writeFile(svgPath, serializedSvg, "utf8");
    console.log(
      `Wrote ${path.relative(root, jsonPath)} (${serializedJson.length} bytes) and ${path.relative(root, svgPath)} (${serializedSvg.length} bytes).`,
    );
  } else {
    const existingJson = await fs.readFile(jsonPath, "utf8");
    const existingSvg = await fs.readFile(svgPath, "utf8");
    assert.equal(
      existingJson,
      serializedJson,
      "docs/balance-record.json differs from live deterministic simulator output! Run with --write to inspect.",
    );
    assert.equal(
      existingSvg,
      serializedSvg,
      "docs/balance-record-before-after.svg differs from live deterministic simulator output! Run with --write to inspect.",
    );
    await verifyMarkdownDocs(root, record, serializedJson);
    console.log("VERIFIED: docs/balance-record.json, docs/balance-record-before-after.svg, README.md, and docs/balance-record.md match live simulator bit-for-bit and pass hygiene checks.");
  }

  const h = record.headlineSummary;
  console.log(
    [
      `Core SHA-256: ${record.checksums.coreSha256}`,
      `Headline 30401-30600: Smuggler ${h.smugglerWinsBefore} -> ${h.smugglerWinsAfter} / ${h.smugglerAppearancesPerArm} (${(h.smugglerRateBefore * 100).toFixed(3)}% -> ${(h.smugglerRateAfter * 100).toFixed(3)}%)`,
      `Guild spread: ${h.spreadBeforePp} -> ${h.spreadAfterPp} pp`,
      `Current 45-55% gate: ${h.freshChecksPassed} fresh pass vs ${h.priorBatchesFailedUnderCurrentPolicy}/${h.priorBatchesTotal} prior matched batches failed`,
      `Reproduced: ${record.discoveryCohorts.length} discovery cohorts, ${record.primaryMatchedBatches.length} primary draw batches, ${record.additionalDrawSplits.length} additional draw splits, ${record.failedCandidates.length} failed candidates, ${record.alternateCapSensitivity.length} alternate-cap splits, ${record.deniedAndUnmeasured.programmaticPatchDenials.length} programmatic denials, 2 Trial Race holdouts, 1 Arena Duel live holdout + 3 service sensitivity checks, 2 imported log-only studies (cinder-run, bastion-skirmish), ${record.redactedLiveReceipts.length} redacted live receipts cross-checked.`,
    ].join("\n"),
  );
}

main().catch((err: unknown) => {
  console.error("reproduce-balance-record failed:", err);
  process.exit(1);
});
