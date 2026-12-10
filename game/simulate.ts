import { ALL_ARCHETYPES, buildCardMap, loadBaseCatalog, MATCHUP_PAIRS } from "./catalog.ts";
import { runMatch, type InternalMatchOutcome } from "./engine.ts";
import { applyBalancePatch } from "./patch.ts";
import { createRng, hashSeed } from "./rng.ts";
import {
  BOT_POLICY_CAVEAT,
  DEFAULT_VALIDATION_GATE,
  type ArchetypeId,
  type BalancePatch,
  type BootstrapCI,
  type BotPolicyId,
  type CardDefinition,
  type CardLiftStat,
  type CoPlayPairStat,
  type GameCatalog,
  type MatchReplayTrace,
  type MatchupStats,
  type PairedMatchupDelta,
  type PairedValidationReport,
  type SeedSplitSpec,
  type SimulationSummary,
  type SplitKind,
  type ValidationGateCheck,
  type ValidationGatePolicy,
  type ValidationGateResult,
} from "../shared/contracts.ts";

export interface SimulateOptions {
  readonly splitKind: SplitKind;
  readonly startSeed: number;
  readonly pairCount: number;
  readonly reusedValidationSplit?: boolean;
  readonly patch?: BalancePatch | null;
  readonly catalog?: GameCatalog;
  readonly bootstrapResamples?: number;
  readonly executableLabel?: string;
}

export interface ValidateOptions {
  readonly splitKind: "validation" | "retune_validation";
  readonly startSeed: number;
  readonly pairCount: number;
  readonly reusedValidationSplit?: boolean;
  readonly patch: BalancePatch;
  readonly catalog?: GameCatalog;
  readonly gatePolicy?: ValidationGatePolicy;
  readonly bootstrapResamples?: number;
  readonly executableLabel?: string;
}

/** Deterministic bot policy assignment per seed so both policies are evaluated on equal matchups. */
export function botPolicyForSeed(seed: number): BotPolicyId {
  return Math.abs(seed) % 2 === 0 ? "engine-first" : "greedy-tempo";
}

/** Seed-paired bootstrap 95% CI (resampling over paired seed units, never treating swapped games as independent). */
export function pairedBootstrapCI(
  seedValues: readonly number[],
  resamples = 1000,
  rngSeed = 424242
): BootstrapCI {
  const n = seedValues.length;
  if (n === 0) {
    return { mean: 0, lower95: 0, upper95: 0, resamples: 0 };
  }
  const mean = seedValues.reduce((acc, v) => acc + v, 0) / n;
  const rng = createRng(rngSeed);
  const means = new Array<number>(resamples);

  for (let b = 0; b < resamples; b += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      sum += seedValues[rng.nextInt(n)]!;
    }
    means[b] = sum / n;
  }

  means.sort((a, b) => a - b);
  return {
    mean,
    lower95: means[Math.floor(0.025 * (resamples - 1))]!,
    upper95: means[Math.ceil(0.975 * (resamples - 1))]!,
    resamples,
  };
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

function makeSplitSpec(
  kind: SplitKind,
  startSeed: number,
  pairCount: number,
  reusedValidationSplit: boolean
): SeedSplitSpec {
  const endSeed = startSeed + pairCount - 1;
  const range = `seeds ${startSeed}-${endSeed}`;
  if (kind === "exploration") {
    return {
      kind,
      label: `Exploration Split (${range})`,
      startSeed,
      pairCount,
      reusedValidationSplit: false,
    };
  }
  if (reusedValidationSplit) {
    return {
      kind,
      label: `Reused Validation Split (${range} — NOT FRESH)`,
      startSeed,
      pairCount,
      reusedValidationSplit: true,
      reusedWarning:
        "This validation split was reused after an earlier run and is not a fresh disjoint sample.",
    };
  }
  if (kind === "retune_validation") {
    return {
      kind,
      label: `Fresh Retune Validation Split (${range})`,
      startSeed,
      pairCount,
      reusedValidationSplit: false,
    };
  }
  return {
    kind,
    label: `Disjoint Validation Split (${range})`,
    startSeed,
    pairCount,
    reusedValidationSplit: false,
  };
}

interface InternalSimulationRun {
  readonly summary: SimulationSummary;
  readonly pairScoresByMatchup: Record<string, readonly number[]>;
  readonly pairScoresByArchetype: Record<ArchetypeId, readonly number[]>;
}

function executeSimulationInternal(
  options: SimulateOptions,
  cardsOverride?: readonly CardDefinition[]
): InternalSimulationRun {
  const t0 = performance.now();
  const catalog = options.catalog ?? loadBaseCatalog();
  const resamples = options.bootstrapResamples ?? 1000;
  const reused = options.reusedValidationSplit ?? false;
  const rulesVersion: "baseline" | "patched" = options.patch ? "patched" : "baseline";

  let activeCards: readonly CardDefinition[] = cardsOverride ?? catalog.cards;
  if (!cardsOverride && options.patch) {
    activeCards = applyBalancePatch(options.patch, catalog).cards;
  }
  const cardMap = buildCardMap(activeCards);

  const pairScoresByMatchup: Record<string, number[]> = {};
  const pairScoresByArchetype: Record<ArchetypeId, number[]> = {
    smuggler: [],
    merchant: [],
    dockwarden: [],
  };

  const cardStats = new Map<
    string,
    {
      playedGames: number;
      playedWins: number;
      notPlayedGames: number;
      notPlayedWins: number;
      turnSum: number;
      playEvents: number;
    }
  >();
  for (const c of activeCards) {
    cardStats.set(c.id, {
      playedGames: 0,
      playedWins: 0,
      notPlayedGames: 0,
      notPlayedWins: 0,
      turnSum: 0,
      playEvents: 0,
    });
  }

  const coPlayStats = new Map<
    string,
    { archetype: ArchetypeId; idA: string; idB: string; count: number; wins: number }
  >();

  let totalGames = 0;
  let totalP1Wins = 0;
  let totalStalemates = 0;

  interface ReplayCandidate {
    score: number;
    seed: number;
    deckA: ArchetypeId;
    deckB: ArchetypeId;
    sideSwapIndex: 0 | 1;
    botPolicy: BotPolicyId;
  }
  const replayCandidates: ReplayCandidate[] = [];
  const matchups: MatchupStats[] = [];

  for (let mIdx = 0; mIdx < MATCHUP_PAIRS.length; mIdx += 1) {
    const [deckA, deckB] = MATCHUP_PAIRS[mIdx]!;
    const matchupKey = `${deckA}_vs_${deckB}`;
    const pairedScoresA: number[] = [];
    const winTurns: number[] = [];
    let p1WinsInMatchup = 0;
    let stalematesInMatchup = 0;

    for (let offset = 0; offset < options.pairCount; offset += 1) {
      const seed = options.startSeed + offset;
      const botPolicy = botPolicyForSeed(seed);

      const g0 = runMatch({
        seed,
        deckA,
        deckB,
        sideSwapIndex: 0,
        botPolicy,
        rulesVersion,
        catalog,
        cardsOverride: activeCards,
        recordReplay: false,
      });

      const g1 = runMatch({
        seed,
        deckA,
        deckB,
        sideSwapIndex: 1,
        botPolicy,
        rulesVersion,
        catalog,
        cardsOverride: activeCards,
        recordReplay: false,
      });

      const pairedScore = (g0.deckAScore + g1.deckAScore) / 2;
      pairedScoresA.push(pairedScore);
      pairScoresByArchetype[deckA].push(pairedScore);
      pairScoresByArchetype[deckB].push(1 - pairedScore);

      for (const g of [g0, g1] as readonly InternalMatchOutcome[]) {
        totalGames += 1;
        winTurns.push(g.winTurn);
        if (g.winnerSeat === 1) {
          p1WinsInMatchup += 1;
          totalP1Wins += 1;
        }
        if (g.reachedTurnCap) {
          stalematesInMatchup += 1;
          totalStalemates += 1;
        }

        // Card lift & co-play telemetry per seat.
        for (let seatIdx = 0; seatIdx < 2; seatIdx += 1) {
          const arch = seatIdx === 0 ? g.p1Archetype : g.p2Archetype;
          const won = g.winnerSeat === seatIdx + 1 ? 1 : 0;
          const playTurnsMap = g.cardPlayTurnsBySeat[seatIdx]!;

          for (const card of activeCards) {
            if (card.archetype !== arch) continue;
            const st = cardStats.get(card.id)!;
            const turnsArr = playTurnsMap.get(card.id);
            if (turnsArr && turnsArr.length > 0) {
              st.playedGames += 1;
              st.playedWins += won;
              for (const t of turnsArr) {
                st.turnSum += t;
                st.playEvents += 1;
              }
            } else {
              st.notPlayedGames += 1;
              st.notPlayedWins += won;
            }
          }

          for (const pairKey of g.sameTurnCoPlaysBySeat[seatIdx]!) {
            const [idA, idB] = pairKey.split("+") as [string, string];
            let entry = coPlayStats.get(pairKey);
            if (!entry) {
              entry = { archetype: arch, idA, idB, count: 0, wins: 0 };
              coPlayStats.set(pairKey, entry);
            }
            entry.count += 1;
            entry.wins += won;
          }
        }

        // Candidate scoring for featured real replays (high action + engine triggers + crisp win).
        const wIdx = g.winnerSeat - 1;
        const burst = g.maxSingleTurnCargo[wIdx]!;
        const triggers = g.engineTriggersBySeat[wIdx]!;
        const candScore = burst * 12 + triggers * 5 - g.winTurn * 1.5;
        replayCandidates.push({
          score: candScore,
          seed,
          deckA,
          deckB,
          sideSwapIndex: g.sideSwapIndex,
          botPolicy,
        });
      }
    }

    pairScoresByMatchup[matchupKey] = pairedScoresA;
    winTurns.sort((a, b) => a - b);
    const totalMatchupGames = options.pairCount * 2;
    const ci = pairedBootstrapCI(pairedScoresA, resamples, hashSeed(options.startSeed, 7001 + mIdx));

    matchups.push({
      deckA,
      deckB,
      pairCount: options.pairCount,
      totalGames: totalMatchupGames,
      deckAWinRate: ci.mean,
      deckAWinRateCI: ci,
      p1WinRate: p1WinsInMatchup / totalMatchupGames,
      medianWinTurn: quantile(winTurns, 0.5),
      p90WinTurn: quantile(winTurns, 0.9),
      stalemateRate: stalematesInMatchup / totalMatchupGames,
    });
  }

  const archetypeWinRates = {} as Record<ArchetypeId, BootstrapCI>;
  for (let i = 0; i < ALL_ARCHETYPES.length; i += 1) {
    const arch = ALL_ARCHETYPES[i]!;
    archetypeWinRates[arch] = pairedBootstrapCI(
      pairScoresByArchetype[arch],
      resamples,
      hashSeed(options.startSeed, 9001 + i)
    );
  }

  const cardLift: CardLiftStat[] = activeCards
    .map((card) => {
      const st = cardStats.get(card.id)!;
      const wrPlayed = st.playedGames > 0 ? st.playedWins / st.playedGames : 0;
      const wrNot = st.notPlayedGames > 0 ? st.notPlayedWins / st.notPlayedGames : 0;
      return {
        cardId: card.id,
        cardName: card.name,
        archetype: card.archetype,
        gamesPlayedIn: st.playedGames,
        winRateWhenPlayed: wrPlayed,
        winRateWhenNotPlayed: wrNot,
        winRateLift: st.playedGames > 0 && st.notPlayedGames > 0 ? wrPlayed - wrNot : 0,
        avgTurnPlayed: st.playEvents > 0 ? st.turnSum / st.playEvents : 0,
      };
    })
    .sort((a, b) => b.winRateLift - a.winRateLift);

  const minCoPlayCount = Math.max(5, Math.floor(options.pairCount * 0.08));
  const topCoPlayPairs: CoPlayPairStat[] = [...coPlayStats.values()]
    .filter((entry) => entry.count >= minCoPlayCount)
    .map((entry) => ({
      cardAId: entry.idA,
      cardAName: cardMap.get(entry.idA)!.name,
      cardBId: entry.idB,
      cardBName: cardMap.get(entry.idB)!.name,
      archetype: entry.archetype,
      sameTurnCount: entry.count,
      winRateWhenCoPlayed: entry.wins / entry.count,
    }))
    .sort((a, b) => b.winRateWhenCoPlayed - a.winRateWhenCoPlayed)
    .slice(0, 8);

  // Pick up to 3 distinct featured replays (1 per matchup where possible, highest action first).
  replayCandidates.sort((a, b) => b.score - a.score || a.seed - b.seed);
  const featuredReplays: MatchReplayTrace[] = [];
  const seenMatchups = new Set<string>();
  for (const cand of replayCandidates) {
    const key = `${cand.deckA}_${cand.deckB}`;
    if (seenMatchups.has(key)) continue;
    seenMatchups.add(key);
    const full = runMatch({
      seed: cand.seed,
      deckA: cand.deckA,
      deckB: cand.deckB,
      sideSwapIndex: cand.sideSwapIndex,
      botPolicy: cand.botPolicy,
      rulesVersion,
      catalog,
      cardsOverride: activeCards,
      recordReplay: true,
    });
    if (full.replay) featuredReplays.push(full.replay);
    if (featuredReplays.length >= 3) break;
  }

  const durationMs = Math.max(1, Math.round(performance.now() - t0));
  const split = makeSplitSpec(options.splitKind, options.startSeed, options.pairCount, reused);

  const summary: SimulationSummary = {
    runId: `sim-${rulesVersion}-${options.splitKind}-s${options.startSeed}-n${options.pairCount}`,
    createdAt: new Date().toISOString(),
    rulesVersion,
    patchApplied: options.patch ?? null,
    split,
    botPolicies: ["greedy-tempo", "engine-first"],
    policyCaveat: BOT_POLICY_CAVEAT,
    executionProvenance: {
      mode: "local_simulator",
      executable: options.executableLabel ?? "node game/cli.ts simulate",
      durationMs,
    },
    overallP1WinRate: totalGames > 0 ? totalP1Wins / totalGames : 0.5,
    overallStalemateRate: totalGames > 0 ? totalStalemates / totalGames : 0,
    archetypeWinRates,
    matchups,
    cardLift,
    topCoPlayPairs,
    featuredReplays,
  };

  return { summary, pairScoresByMatchup, pairScoresByArchetype };
}

export function runSimulationSummary(options: SimulateOptions): SimulationSummary {
  return executeSimulationInternal(options).summary;
}

export function runPairedValidation(options: ValidateOptions): PairedValidationReport {
  const catalog = options.catalog ?? loadBaseCatalog();
  const gatePolicy = options.gatePolicy ?? DEFAULT_VALIDATION_GATE;
  const resamples = options.bootstrapResamples ?? 1000;
  const reused = options.reusedValidationSplit ?? false;

  const { cards: patchedCards } = applyBalancePatch(options.patch, catalog);

  const baseRun = executeSimulationInternal(
    {
      splitKind: options.splitKind,
      startSeed: options.startSeed,
      pairCount: options.pairCount,
      reusedValidationSplit: reused,
      patch: null,
      catalog,
      bootstrapResamples: resamples,
      executableLabel: options.executableLabel ?? "node game/cli.ts validate (baseline)",
    },
    catalog.cards
  );

  const patchRun = executeSimulationInternal(
    {
      splitKind: options.splitKind,
      startSeed: options.startSeed,
      pairCount: options.pairCount,
      reusedValidationSplit: reused,
      patch: options.patch,
      catalog,
      bootstrapResamples: resamples,
      executableLabel: options.executableLabel ?? "node game/cli.ts validate (patched)",
    },
    patchedCards
  );

  const archetypeDeltas = {} as Record<ArchetypeId, BootstrapCI>;
  for (let i = 0; i < ALL_ARCHETYPES.length; i += 1) {
    const arch = ALL_ARCHETYPES[i]!;
    const baseScores = baseRun.pairScoresByArchetype[arch];
    const patScores = patchRun.pairScoresByArchetype[arch];
    const deltas = baseScores.map((b, idx) => patScores[idx]! - b);
    archetypeDeltas[arch] = pairedBootstrapCI(
      deltas,
      resamples,
      hashSeed(options.startSeed, 11001 + i)
    );
  }

  const matchupDeltas: PairedMatchupDelta[] = [];
  for (let mIdx = 0; mIdx < MATCHUP_PAIRS.length; mIdx += 1) {
    const [deckA, deckB] = MATCHUP_PAIRS[mIdx]!;
    const key = `${deckA}_vs_${deckB}`;
    const baseScores = baseRun.pairScoresByMatchup[key]!;
    const patScores = patchRun.pairScoresByMatchup[key]!;
    const deltas = baseScores.map((b, idx) => patScores[idx]! - b);
    const deltaCI = pairedBootstrapCI(deltas, resamples, hashSeed(options.startSeed, 13001 + mIdx));

    const baseM = baseRun.summary.matchups[mIdx]!;
    const patM = patchRun.summary.matchups[mIdx]!;

    matchupDeltas.push({
      deckA,
      deckB,
      baselineWinRate: baseM.deckAWinRate,
      patchedWinRate: patM.deckAWinRate,
      delta: deltaCI.mean,
      deltaCI,
      baselineStalemateRate: baseM.stalemateRate,
      patchedStalemateRate: patM.stalemateRate,
      baselineMedianTurn: baseM.medianWinTurn,
      patchedMedianTurn: patM.medianWinTurn,
    });
  }

  // Evaluate ValidationGatePolicy checks.
  const checks: ValidationGateCheck[] = [];

  for (const arch of ALL_ARCHETYPES) {
    const wr = patchRun.summary.archetypeWinRates[arch].mean;
    const passed = wr >= gatePolicy.minArchetypeWinRate && wr <= gatePolicy.maxArchetypeWinRate;
    checks.push({
      id: `archetype_wr_${arch}`,
      label: `${arch} overall win rate (bot policy)`,
      passed,
      observed: `${(wr * 100).toFixed(1)}%`,
      threshold: `${(gatePolicy.minArchetypeWinRate * 100).toFixed(0)}%–${(gatePolicy.maxArchetypeWinRate * 100).toFixed(0)}%`,
    });
  }

  for (const md of matchupDeltas) {
    const wr = md.patchedWinRate;
    const passed = wr >= gatePolicy.minMatchupWinRate && wr <= gatePolicy.maxMatchupWinRate;
    checks.push({
      id: `matchup_wr_${md.deckA}_vs_${md.deckB}`,
      label: `${md.deckA} vs ${md.deckB} win rate`,
      passed,
      observed: `${(wr * 100).toFixed(1)}%`,
      threshold: `${(gatePolicy.minMatchupWinRate * 100).toFixed(0)}%–${(gatePolicy.maxMatchupWinRate * 100).toFixed(0)}%`,
    });
  }

  const stalePassed = patchRun.summary.overallStalemateRate <= gatePolicy.maxStalemateRate;
  checks.push({
    id: "stalemate_cap",
    label: "Overall turn-cap stalemate rate",
    passed: stalePassed,
    observed: `${(patchRun.summary.overallStalemateRate * 100).toFixed(1)}%`,
    threshold: `<= ${(gatePolicy.maxStalemateRate * 100).toFixed(0)}%`,
  });

  const staleDelta = patchRun.summary.overallStalemateRate - baseRun.summary.overallStalemateRate;
  const staleDeltaPassed = staleDelta <= gatePolicy.maxStalemateIncrease;
  checks.push({
    id: "stalemate_increase",
    label: "Stalemate rate increase vs baseline",
    passed: staleDeltaPassed,
    observed: `${staleDelta >= 0 ? "+" : ""}${(staleDelta * 100).toFixed(1)}%`,
    threshold: `<= +${(gatePolicy.maxStalemateIncrease * 100).toFixed(0)}%`,
  });

  const allPassed = checks.every((c) => c.passed);
  const failedCount = checks.filter((c) => !c.passed).length;
  const gate: ValidationGateResult = {
    passed: allPassed,
    policy: gatePolicy,
    checks,
    summary: allPassed
      ? `Passed all ${checks.length} diagnostic checks under Greedy-Tempo & Engine-First bots on ${patchRun.summary.split.label}.`
      : `Failed ${failedCount} of ${checks.length} diagnostic checks under Greedy-Tempo & Engine-First bots; print-and-play export blocked.`,
    exportAllowed: allPassed,
  };

  return {
    validationId: `val-${options.patch.patchId}-${options.splitKind}-s${options.startSeed}`,
    createdAt: new Date().toISOString(),
    split: patchRun.summary.split,
    patch: options.patch,
    baseline: baseRun.summary,
    patched: patchRun.summary,
    archetypeDeltas,
    matchupDeltas,
    gate,
    artifacts: null,
  };
}
