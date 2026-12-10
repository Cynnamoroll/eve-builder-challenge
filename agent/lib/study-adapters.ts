import { formatCardRulesText, MATCHUP_PAIRS } from "../../game/catalog.ts";
import catalogSource from "../../game/cards.json" with { type: "json" };
import { DEFAULT_VALIDATION_GATE, PATCH_POLICY_LIMITS, type GameCatalog } from "../../shared/contracts.ts";
import { runMatch } from "../../game/engine.ts";
import { botPolicyForSeed, runPairedValidation } from "../../game/simulate.ts";
import type { Edit, Study, Trial } from "../../shared/balance-study.ts";
import {
  checkEdit,
  parseStudy,
  studyDigest,
  summarize,
} from "../../shared/balance-study.ts";

type DemoStudyKey = "harbor-guild" | "trial-race" | "arena-duel";
type HarborCardField = "draw" | "coinRefund";
type ArenaDuelTunableId = "vanguard.strike_damage" | "vanguard.armor";

interface TrustedDemoEntry {
  readonly key: DemoStudyKey;
  readonly study: Study;
  readonly digest: string;
  readonly maxDiscoverySeed: number;
  readonly targetGroupDiscoveryCount: number;
}

const DISCOVERY_SEED_START = 1;
const DISCOVERY_SEED_END = 200;
const HOLDOUT_SEED_COUNT = 200;
const MAX_HOLDOUT_START_SEED = 1_000_000;

const HARBOR_GAME_ID = "harbor-guild";
// A static asset import also works inside eve's compiled tool bundle.
// The catalog, display rules, engine and policy still come from the frozen game.
function loadBaseCatalog(): GameCatalog {
  const source = catalogSource as Omit<GameCatalog, "editableBounds">;
  return {
    ...source,
    cards: source.cards.map(card => ({ ...card, rulesText: formatCardRulesText(card) })),
    editableBounds: { ...PATCH_POLICY_LIMITS.fieldBounds },
  };
}
const HARBOR_RULES_VERSION = catalogSource.version;
const HARBOR_METRIC_ID = "win-rate";
const HARBOR_TARGET_GROUP = "smuggler";
const HARBOR_CARD_ID = "tide_ledger";

const TRIAL_RACE_GAME_ID = "trial-race";
const TRIAL_RACE_RULES_VERSION = "baseline";
const TRIAL_RACE_METRIC_ID = "race.duration";
const TRIAL_RACE_GROUP = "all";
const TRIAL_RACE_TUNABLE_ID = "pace";
const TRIAL_RACE_BASE_DISTANCE_METERS = 520;
const TRIAL_RACE_HALF_SPREAD_METERS = 20;

const ARENA_DUEL_GAME_ID = "arena-duel";
const ARENA_DUEL_RULES_VERSION = "1.0.0";
const ARENA_DUEL_METRIC_ID = "win-rate";
const ARENA_DUEL_TARGET_GROUP = "vanguard";
const ARENA_DUEL_OPPONENT_GROUP = "ranger";
const ARENA_DUEL_BASELINE_STRIKE = 12;
const ARENA_DUEL_BASELINE_ARMOR = 2;
const ARENA_DUEL_VANGUARD_HP = 60;
const ARENA_DUEL_RANGER_HP = 54;
const ARENA_DUEL_RANGER_VOLLEY = 11;
const ARENA_DUEL_RANGER_ARMOR = 1;
const ARENA_DUEL_MAX_ROUNDS = 25;

const trustedDemoCache = new Map<DemoStudyKey, TrustedDemoEntry>();

function buildHarborGuildDemo(): TrustedDemoEntry {
  const catalog = loadBaseCatalog();
  const ledger = catalog.cards.find((card) => card.id === HARBOR_CARD_ID);
  if (ledger?.draw === undefined || ledger.coinRefund === undefined) throw new Error("Missing baseline Tide Ledger stats.");
  const drawCurrent = ledger.draw;
  const coinRefundCurrent = ledger.coinRefund;

  const rows: Study["data"]["rows"] = [];
  let smugglerRows = 0;

  for (let seed = DISCOVERY_SEED_START; seed <= DISCOVERY_SEED_END; seed += 1) {
    const botPolicy = botPolicyForSeed(seed);
    let pairIndex = 0;
    for (const [deckA, deckB] of MATCHUP_PAIRS) {
      for (const sideSwapIndex of [0, 1] as const) {
        const match = runMatch({
          seed,
          deckA,
          deckB,
          sideSwapIndex,
          botPolicy,
          rulesVersion: "baseline",
          catalog,
          recordReplay: false,
        });
        const matchId = `${HARBOR_GAME_ID}-s${seed}-p${pairIndex}-swap${sideSwapIndex}`;
        rows.push({
          matchId,
          group: match.p1Archetype,
          value: match.winnerArchetype === match.p1Archetype ? 1 : 0,
          seed,
        });
        rows.push({
          matchId,
          group: match.p2Archetype,
          value: match.winnerArchetype === match.p2Archetype ? 1 : 0,
          seed,
        });
        if (match.p1Archetype === HARBOR_TARGET_GROUP) {
          smugglerRows += 1;
        }
        if (match.p2Archetype === HARBOR_TARGET_GROUP) {
          smugglerRows += 1;
        }
      }
      pairIndex += 1;
    }
  }

  const study = parseStudy({
    schemaVersion: 1,
    profile: {
      gameId: HARBOR_GAME_ID,
      rulesVersion: HARBOR_RULES_VERSION,
      metric: {
        id: HARBOR_METRIC_ID,
        unit: "fraction",
        group: HARBOR_TARGET_GROUP,
        target: [DEFAULT_VALIDATION_GATE.minArchetypeWinRate, DEFAULT_VALIDATION_GATE.maxArchetypeWinRate],
        minSamples: 40,
      },
      tunables: [
        {
          id: `${HARBOR_CARD_ID}.draw`,
          current: drawCurrent,
          min: 0,
          max: 2,
          step: 1,
        },
        {
          id: `${HARBOR_CARD_ID}.coinRefund`,
          current: coinRefundCurrent,
          min: 0,
          max: 2,
          step: 1,
        },
      ],
    },
    data: {
      id: `${HARBOR_GAME_ID}-${HARBOR_RULES_VERSION}-sim-${DISCOVERY_SEED_START}-${DISCOVERY_SEED_END}`,
      gameId: HARBOR_GAME_ID,
      rulesVersion: HARBOR_RULES_VERSION,
      metricId: HARBOR_METRIC_ID,
      source: "simulated",
      rows,
    },
  });

  return {
    key: "harbor-guild",
    study,
    digest: studyDigest(study),
    maxDiscoverySeed: DISCOVERY_SEED_END,
    targetGroupDiscoveryCount: smugglerRows,
  };
}

function splitMix32Next(state: number): number {
  let z = (state + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
}

function raceTrackDistanceMeters(seed: number): number {
  const s1 = splitMix32Next(seed >>> 0);
  const s2 = splitMix32Next(s1);
  const u1 = s1 / 0x100000000;
  const u2 = s2 / 0x100000000;
  const triangularOffset = (u1 + u2 - 1) * TRIAL_RACE_HALF_SPREAD_METERS;
  return TRIAL_RACE_BASE_DISTANCE_METERS + triangularOffset;
}

function buildTrialRaceDemo(): TrustedDemoEntry {
  const baselinePace = 8;
  const rows: Study["data"]["rows"] = [];

  for (let seed = DISCOVERY_SEED_START; seed <= DISCOVERY_SEED_END; seed += 1) {
    const distance = raceTrackDistanceMeters(seed);
    rows.push({
      matchId: `${TRIAL_RACE_GAME_ID}-s${seed}`,
      group: TRIAL_RACE_GROUP,
      value: distance / baselinePace,
      seed,
    });
  }

  const study = parseStudy({
    schemaVersion: 1,
    profile: {
      gameId: TRIAL_RACE_GAME_ID,
      rulesVersion: TRIAL_RACE_RULES_VERSION,
      metric: {
        id: TRIAL_RACE_METRIC_ID,
        unit: "seconds",
        group: TRIAL_RACE_GROUP,
        target: [50, 54],
        minSamples: 40,
      },
      tunables: [
        {
          id: TRIAL_RACE_TUNABLE_ID,
          current: baselinePace,
          min: 6,
          max: 14,
          step: 1,
        },
      ],
    },
    data: {
      id: `${TRIAL_RACE_GAME_ID}-${TRIAL_RACE_RULES_VERSION}-sim-${DISCOVERY_SEED_START}-${DISCOVERY_SEED_END}`,
      gameId: TRIAL_RACE_GAME_ID,
      rulesVersion: TRIAL_RACE_RULES_VERSION,
      metricId: TRIAL_RACE_METRIC_ID,
      source: "simulated",
      rows,
    },
  });

  return {
    key: "trial-race",
    study,
    digest: studyDigest(study),
    maxDiscoverySeed: DISCOVERY_SEED_END,
    targetGroupDiscoveryCount: rows.length,
  };
}

// Non-card 1v1 tactical skirmish duel (zero cards, zero decks, zero economy).
// Per-round coupled RNG guarantees identical combat rolls on every (seed, initiativeSwap, round)
// across baseline and candidate rules; every seed is evaluated twice with initiative swapped.
function runArenaDuelMatch(
  seed: number,
  initiativeSwap: 0 | 1,
  vanguardStrikeDamage: number,
  vanguardArmor: number,
): "vanguard" | "ranger" {
  let vanguardHp = ARENA_DUEL_VANGUARD_HP;
  let rangerHp = ARENA_DUEL_RANGER_HP;
  const vanguardFirst = initiativeSwap === 0;

  for (let round = 1; round <= ARENA_DUEL_MAX_ROUNDS; round += 1) {
    let roundSeed =
      (Math.imul(seed >>> 0, 0x9e3779b1) ^
        Math.imul(round, 0x7feb352d) ^
        (initiativeSwap === 1 ? 0x85ebca6b : 0x27d4eb2f)) >>>
      0;
    const roll = (bound: number): number => {
      roundSeed = splitMix32Next(roundSeed);
      return roundSeed % bound;
    };

    const vanguardVariance = roll(4) + roll(4) - 3; // [-3..+3]
    const rangerVariance = roll(4) + roll(4) - 3; // [-3..+3]
    const rangerCrit = roll(4) === 0 ? 4 : 0; // 25% precision crit (+4)

    const order: readonly ("vanguard" | "ranger")[] = vanguardFirst
      ? ["vanguard", "ranger"]
      : ["ranger", "vanguard"];

    for (const actor of order) {
      if (actor === "vanguard") {
        const damage = Math.max(
          1,
          vanguardStrikeDamage + vanguardVariance - ARENA_DUEL_RANGER_ARMOR,
        );
        rangerHp -= damage;
        if (rangerHp <= 0) {
          return "vanguard";
        }
      } else {
        const damage = Math.max(
          1,
          ARENA_DUEL_RANGER_VOLLEY + rangerVariance + rangerCrit - vanguardArmor,
        );
        vanguardHp -= damage;
        if (vanguardHp <= 0) {
          return "ranger";
        }
      }
    }
  }

  return vanguardHp >= rangerHp ? "vanguard" : "ranger";
}

function buildArenaDuelRows(
  startSeed: number,
  endSeed: number,
  matchIdPrefix: string,
  vanguardStrikeDamage: number,
  vanguardArmor: number,
): Study["data"]["rows"] {
  const rows: Study["data"]["rows"] = [];
  for (let seed = startSeed; seed <= endSeed; seed += 1) {
    for (const initiativeSwap of [0, 1] as const) {
      const winner = runArenaDuelMatch(
        seed,
        initiativeSwap,
        vanguardStrikeDamage,
        vanguardArmor,
      );
      const matchId = `${matchIdPrefix}-s${seed}-init${initiativeSwap}`;
      rows.push({
        matchId,
        group: ARENA_DUEL_TARGET_GROUP,
        value: winner === ARENA_DUEL_TARGET_GROUP ? 1 : 0,
        seed,
      });
      rows.push({
        matchId,
        group: ARENA_DUEL_OPPONENT_GROUP,
        value: winner === ARENA_DUEL_OPPONENT_GROUP ? 1 : 0,
        seed,
      });
    }
  }
  return rows;
}

function buildArenaDuelDemo(): TrustedDemoEntry {
  const rows = buildArenaDuelRows(
    DISCOVERY_SEED_START,
    DISCOVERY_SEED_END,
    ARENA_DUEL_GAME_ID,
    ARENA_DUEL_BASELINE_STRIKE,
    ARENA_DUEL_BASELINE_ARMOR,
  );

  const study = parseStudy({
    schemaVersion: 1,
    profile: {
      gameId: ARENA_DUEL_GAME_ID,
      rulesVersion: ARENA_DUEL_RULES_VERSION,
      metric: {
        id: ARENA_DUEL_METRIC_ID,
        unit: "fraction",
        group: ARENA_DUEL_TARGET_GROUP,
        target: [0.45, 0.55],
        minSamples: 40,
      },
      tunables: [
        {
          id: "vanguard.strike_damage",
          current: ARENA_DUEL_BASELINE_STRIKE,
          min: 8,
          max: 14,
          step: 1,
        },
        {
          id: "vanguard.armor",
          current: ARENA_DUEL_BASELINE_ARMOR,
          min: 0,
          max: 4,
          step: 1,
        },
      ],
    },
    data: {
      id: `${ARENA_DUEL_GAME_ID}-${ARENA_DUEL_RULES_VERSION}-sim-${DISCOVERY_SEED_START}-${DISCOVERY_SEED_END}`,
      gameId: ARENA_DUEL_GAME_ID,
      rulesVersion: ARENA_DUEL_RULES_VERSION,
      metricId: ARENA_DUEL_METRIC_ID,
      source: "simulated",
      rows,
    },
  });

  return {
    key: "arena-duel",
    study,
    digest: studyDigest(study),
    maxDiscoverySeed: DISCOVERY_SEED_END,
    targetGroupDiscoveryCount: HOLDOUT_SEED_COUNT * 2,
  };
}

function getTrustedDemo(key: DemoStudyKey): TrustedDemoEntry {
  const cached = trustedDemoCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const built =
    key === "harbor-guild"
      ? buildHarborGuildDemo()
      : key === "trial-race"
        ? buildTrialRaceDemo()
        : buildArenaDuelDemo();
  trustedDemoCache.set(key, built);
  return built;
}

function trustedKeyForGameId(gameId: string): DemoStudyKey | null {
  if (gameId === HARBOR_GAME_ID) {
    return "harbor-guild";
  }
  if (gameId === TRIAL_RACE_GAME_ID) {
    return "trial-race";
  }
  if (gameId === ARENA_DUEL_GAME_ID) {
    return "arena-duel";
  }
  return null;
}

function assertValidHoldoutStartSeed(
  startSeed: number,
  maxDiscoverySeed: number,
): void {
  if (!Number.isInteger(startSeed) || !Number.isSafeInteger(startSeed)) {
    throw new RangeError(
      `Holdout startSeed must be a finite integer; received ${String(startSeed)}.`,
    );
  }
  if (startSeed <= maxDiscoverySeed) {
    throw new RangeError(
      `Holdout startSeed (${startSeed}) must be strictly greater than discovery max seed (${maxDiscoverySeed}).`,
    );
  }
  if (startSeed > MAX_HOLDOUT_START_SEED) {
    throw new RangeError(
      `Holdout startSeed (${startSeed}) exceeds maximum allowed bound (${MAX_HOLDOUT_START_SEED}).`,
    );
  }
}

function parseHarborTunableField(editId: string): HarborCardField {
  if (editId === `${HARBOR_CARD_ID}.draw`) {
    return "draw";
  }
  if (editId === `${HARBOR_CARD_ID}.coinRefund`) {
    return "coinRefund";
  }
  throw new Error(`Unsupported Harbor Guild tunable id: ${editId}`);
}

function evaluateHarborGuild(
  trusted: TrustedDemoEntry,
  edit: Edit,
  startSeed: number,
): Trial {
  const field = parseHarborTunableField(edit.id);
  const endSeed = startSeed + HOLDOUT_SEED_COUNT - 1;
  const catalog = loadBaseCatalog();

  const result = runPairedValidation({
    splitKind: "retune_validation",
    startSeed,
    pairCount: HOLDOUT_SEED_COUNT,
    patch: {
      patchId: `trusted-${HARBOR_CARD_ID}-${field}-${edit.from}-to-${edit.to}-s${startSeed}`,
      title: `Tune ${edit.id} from ${edit.from} to ${edit.to}`,
      rationale: `Trusted paired holdout validation on seeds ${startSeed}..${endSeed} for ${edit.id} (${edit.from} -> ${edit.to}).`,
      edits: [
        {
          cardId: HARBOR_CARD_ID,
          field,
          from: edit.from,
          to: edit.to,
        },
      ],
    },
    catalog,
  });

  const before = result.baseline.archetypeWinRates.smuggler.mean;
  const after = result.patched.archetypeWinRates.smuggler.mean;
  const passed = Boolean(result.gate.passed && result.gate.exportAllowed);
  const sampleCountPerArm = HOLDOUT_SEED_COUNT * MATCHUP_PAIRS.length * 2;
  const smugglerGamesPerArm = trusted.targetGroupDiscoveryCount;

  const note =
    `Paired Harbor Guild retune_validation across seeds ${startSeed}..${endSeed}: ` +
    `sampleCountPerArm=${sampleCountPerArm} counts all simulated games per arm ` +
    `(${HOLDOUT_SEED_COUNT} seeds x ${MATCHUP_PAIRS.length} matchup pairs x 2 side swaps); ` +
    `the smuggler win-rate denominator is ${smugglerGamesPerArm} smuggler games per arm ` +
    `(excluding non-smuggler matchups). ` +
    `Gate: passed=${result.gate.passed}, exportAllowed=${result.gate.exportAllowed}. ` +
    `Failed checks: ${result.gate.checks.filter(c => !c.passed).map(c => `${c.label}: ${c.observed} vs ${c.threshold}`).join('; ') || 'none'}.`;

  return {
    before,
    after,
    sampleCountPerArm,
    passed,
    startSeed,
    endSeed,
    source: "simulated",
    note,
  };
}

function evaluateTrialRace(
  trusted: TrustedDemoEntry,
  edit: Edit,
  startSeed: number,
): Trial {
  if (edit.id !== TRIAL_RACE_TUNABLE_ID) {
    throw new Error(`Unsupported trial-race tunable id: ${edit.id}`);
  }

  const endSeed = startSeed + HOLDOUT_SEED_COUNT - 1;
  const baselineRows: Study["data"]["rows"] = [];
  const patchedRows: Study["data"]["rows"] = [];

  for (let seed = startSeed; seed <= endSeed; seed += 1) {
    const distance = raceTrackDistanceMeters(seed);
    const matchId = `${TRIAL_RACE_GAME_ID}-holdout-s${seed}`;
    baselineRows.push({
      matchId,
      group: TRIAL_RACE_GROUP,
      value: distance / edit.from,
      seed,
    });
    patchedRows.push({
      matchId,
      group: TRIAL_RACE_GROUP,
      value: distance / edit.to,
      seed,
    });
  }

  const baselineSummary = summarize({
    ...trusted.study,
    data: {
      ...trusted.study.data,
      id: `${TRIAL_RACE_GAME_ID}-holdout-baseline-${startSeed}-${endSeed}`,
      rows: baselineRows,
    },
  });
  const patchedSummary = summarize({
    ...trusted.study,
    data: {
      ...trusted.study.data,
      id: `${TRIAL_RACE_GAME_ID}-holdout-patched-${startSeed}-${endSeed}`,
      rows: patchedRows,
    },
  });

  if (baselineSummary.mean === null || patchedSummary.mean === null) {
    throw new Error("Trial-race holdout produced no valid duration samples.");
  }

  const [targetMin, targetMax] = trusted.study.profile.metric.target;
  const passed = patchedSummary.state === "on-target";
  const note =
    `Matched-world trial-race holdout across seeds ${startSeed}..${endSeed} ` +
    `(${HOLDOUT_SEED_COUNT} deterministic ~${TRIAL_RACE_BASE_DISTANCE_METERS}m tracks per arm): ` +
    `pace ${edit.from} -> ${edit.to}, mean duration ${baselineSummary.mean.toFixed(2)}s -> ` +
    `${patchedSummary.mean.toFixed(2)}s vs target [${targetMin}, ${targetMax}]s ` +
    `(${patchedSummary.state}).`;

  return {
    before: baselineSummary.mean,
    after: patchedSummary.mean,
    sampleCountPerArm: patchedSummary.sampleCount,
    passed,
    startSeed,
    endSeed,
    source: "simulated",
    note,
  };
}

function parseArenaDuelTunable(editId: string): ArenaDuelTunableId {
  if (editId === "vanguard.strike_damage" || editId === "vanguard.armor") {
    return editId;
  }
  throw new Error(`Unsupported arena-duel tunable id: ${editId}`);
}

function evaluateArenaDuel(
  trusted: TrustedDemoEntry,
  edit: Edit,
  startSeed: number,
): Trial {
  const tunableId = parseArenaDuelTunable(edit.id);
  const endSeed = startSeed + HOLDOUT_SEED_COUNT - 1;

  const baseStrike = ARENA_DUEL_BASELINE_STRIKE;
  const baseArmor = ARENA_DUEL_BASELINE_ARMOR;
  const nextStrike = tunableId === "vanguard.strike_damage" ? edit.to : baseStrike;
  const nextArmor = tunableId === "vanguard.armor" ? edit.to : baseArmor;

  const baselineRows = buildArenaDuelRows(
    startSeed,
    endSeed,
    `${ARENA_DUEL_GAME_ID}-base`,
    baseStrike,
    baseArmor,
  );
  const patchedRows = buildArenaDuelRows(
    startSeed,
    endSeed,
    `${ARENA_DUEL_GAME_ID}-cand`,
    nextStrike,
    nextArmor,
  );

  const baselineVanguard = summarize({
    ...trusted.study,
    data: {
      ...trusted.study.data,
      id: `${ARENA_DUEL_GAME_ID}-holdout-base-${startSeed}-${endSeed}`,
      rows: baselineRows,
    },
  });
  const patchedVanguard = summarize({
    ...trusted.study,
    data: {
      ...trusted.study.data,
      id: `${ARENA_DUEL_GAME_ID}-holdout-cand-${startSeed}-${endSeed}`,
      rows: patchedRows,
    },
  });
  const patchedRanger = summarize({
    ...trusted.study,
    profile: {
      ...trusted.study.profile,
      metric: {
        ...trusted.study.profile.metric,
        group: ARENA_DUEL_OPPONENT_GROUP,
      },
    },
    data: {
      ...trusted.study.data,
      id: `${ARENA_DUEL_GAME_ID}-holdout-cand-${startSeed}-${endSeed}`,
      rows: patchedRows,
    },
  });

  if (
    baselineVanguard.mean === null ||
    patchedVanguard.mean === null ||
    patchedRanger.mean === null
  ) {
    throw new Error("Arena-duel holdout produced no valid win/loss samples.");
  }

  const [targetMin, targetMax] = trusted.study.profile.metric.target;
  const passed =
    patchedVanguard.state === "on-target" &&
    patchedRanger.state === "on-target";
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  const note =
    `Matched-world arena-duel seeds ${startSeed}..${endSeed} (${patchedVanguard.sampleCount} initiative-swapped duels/arm): ` +
    `${edit.id} ${edit.from}->${edit.to}, vanguard ${pct(baselineVanguard.mean)}->${pct(patchedVanguard.mean)}, ` +
    `ranger ${pct(patchedRanger.mean)} vs [${pct(targetMin)}, ${pct(targetMax)}].`;

  return {
    before: baselineVanguard.mean,
    after: patchedVanguard.mean,
    sampleCountPerArm: patchedVanguard.sampleCount,
    passed,
    startSeed,
    endSeed,
    source: "simulated",
    note,
  };
}

export function demoStudy(
  key: "harbor-guild" | "trial-race" | "arena-duel",
): Study {
  if (key !== "harbor-guild" && key !== "trial-race" && key !== "arena-duel") {
    throw new Error(`Unknown demo study key: ${String(key)}`);
  }
  return structuredClone(getTrustedDemo(key).study);
}

export function evaluateTrusted(
  study: Study,
  edit: Edit,
  startSeed: number,
): Trial | null {
  let parsed: Study;
  try {
    parsed = parseStudy(study);
  } catch {
    return null;
  }

  if (parsed.data.source !== "simulated") {
    return null;
  }

  const trustedKey = trustedKeyForGameId(parsed.profile.gameId);
  if (trustedKey === null) {
    return null;
  }

  const trusted = getTrustedDemo(trustedKey);
  if (studyDigest(parsed) !== trusted.digest) {
    return null;
  }

  checkEdit(trusted.study, edit);
  assertValidHoldoutStartSeed(startSeed, trusted.maxDiscoverySeed);

  if (trustedKey === "harbor-guild") {
    return evaluateHarborGuild(trusted, edit, startSeed);
  }
  if (trustedKey === "trial-race") {
    return evaluateTrialRace(trusted, edit, startSeed);
  }
  return evaluateArenaDuel(trusted, edit, startSeed);
}
