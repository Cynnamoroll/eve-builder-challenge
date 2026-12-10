import {
  approvalDigest,
  checkEdit,
  parseStudy,
  studyDigest,
  summarize,
  type Edit,
  type Study,
  type Trial,
} from "../../shared/balance-study.ts";
import { demoStudy, evaluateTrusted } from "./study-adapters.ts";
import { loadStudy, reserveHoldout } from "./study-store.ts";

export const BUILTIN_STUDY_KEYS = ["harbor-guild", "trial-race", "arena-duel"] as const;
export type BuiltinStudyKey = (typeof BUILTIN_STUDY_KEYS)[number];

export type StudyEvaluationMode = "trusted-simulator" | "hypothesis-only";
export type TrialOutcomeState = "validated" | "failed" | "hypothesis-only";

export interface StudyEditInput {
  studyKey: string;
  expectedStudyDigest: string;
  edit: Edit;
}

export interface CompactTunable {
  id: string;
  current: number;
  min: number;
  max: number;
  step: number;
}

export interface StudyProvenance {
  studyKey: string;
  studyDigest: string;
  datasetId: string;
  gameId: string;
  rulesVersion: string;
  metricId: string;
  group: string;
  unit: string;
  source: Study["data"]["source"];
  trustedBuiltin: boolean;
  evaluationMode: StudyEvaluationMode;
}

export interface CompactStudySummary {
  state: ReturnType<typeof summarize>["state"];
  mean: ReturnType<typeof summarize>["mean"];
  sampleCount: number;
  missing: number;
  totalRows: number;
  group: string;
  unit: string;
  target: [number, number];
  source: Study["data"]["source"];
}

export interface InspectStudyResult {
  scopeLabel: string;
  studyKey: string;
  studyDigest: string;
  profile: {
    gameId: string;
    rulesVersion: string;
    metric: {
      id: string;
      unit: string;
      group: string;
      target: [number, number];
      minSamples: number;
    };
    tunables: CompactTunable[];
  };
  provenance: StudyProvenance;
  summary: CompactStudySummary;
  limits: string[];
}

export type AssessEditResult =
  | {
      ok: true;
      studyKey: string;
      studyDigest: string;
      gameId: string;
      rulesVersion: string;
      metricId: string;
      source: Study["data"]["source"];
      tunable: CompactTunable;
      edit: Edit;
      trustedEvaluationAvailable: boolean;
      evaluationMode: StudyEvaluationMode;
    }
  | {
      ok: false;
      reason: string;
    };

export interface ApplyApprovedEditResult {
  state: TrialOutcomeState;
  decision: string;
  receipt: string;
  provenance: StudyProvenance & {
    sessionId: string;
    approvalReceipt: string;
    liveWritePerformed: false;
  };
  counts: {
    baselineSampleCount: number;
    baselineMissing: number;
    baselineTotalRows: number;
    minSamples: number;
    trialSampleCountPerArm: number;
  };
  target: {
    metricId: string;
    group: string;
    unit: string;
    range: [number, number];
    minSamples: number;
    baselineState: ReturnType<typeof summarize>["state"];
    baselineMean: ReturnType<typeof summarize>["mean"];
  };
  change: {
    tunableId: string;
    from: number;
    to: number;
    delta: number;
    bounds: {
      min: number;
      max: number;
      step: number;
    };
  };
  trial: Trial | null;
  limits: string[];
}

type InternalAssessment =
  | {
      ok: true;
      studyKey: string;
      study: Study;
      studyDigest: string;
      tunable: CompactTunable;
      edit: Edit;
      trustedBuiltin: boolean;
      evaluationMode: StudyEvaluationMode;
    }
  | {
      ok: false;
      reason: string;
    };

const SAFE_STUDY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function describeAvailableBuiltins(
  builtins: readonly string[] = BUILTIN_STUDY_KEYS,
): string {
  if (builtins.length === 0) {
    return "";
  }
  return ` Available builtin studies: ${builtins.join(", ")}.`;
}

function isBuiltinStudyKey(key: string): key is BuiltinStudyKey {
  return key === "harbor-guild" || key === "trial-race" || key === "arena-duel";
}

function validateStudyKey(key: string): string {
  if (
    typeof key !== "string" ||
    key.length === 0 ||
    key !== key.trim() ||
    key.includes("..") ||
    key.includes("/") ||
    key.includes("\\") ||
    key.includes(":") ||
    key.includes("\0") ||
    !SAFE_STUDY_KEY_PATTERN.test(key)
  ) {
    throw new Error(
      `Invalid studyKey "${String(key)}": expected a registered study identifier without path separators or URL schemes.`,
    );
  }
  return key;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return String(error);
}

async function loadCanonicalStudy(studyKey: string): Promise<Study> {
  const safeKey = validateStudyKey(studyKey);
  const loaded = await loadStudy(safeKey);
  if (!loaded) {
    throw new Error(`Study "${safeKey}" was not found.`);
  }
  return parseStudy(loaded);
}

function isTrustedBuiltinStudy(
  studyKey: string,
  study: Study,
  actualDigest: string,
): boolean {
  if (!isBuiltinStudyKey(studyKey)) {
    return false;
  }
  if (study.data.source !== "simulated") {
    return false;
  }
  try {
    const canonicalBuiltin = parseStudy(demoStudy(studyKey));
    if (canonicalBuiltin.data.source !== "simulated") {
      return false;
    }
    return actualDigest === studyDigest(canonicalBuiltin);
  } catch {
    return false;
  }
}

function buildProvenance(
  studyKey: string,
  study: Study,
  actualDigest: string,
  trustedBuiltin: boolean,
): StudyProvenance {
  return {
    studyKey,
    studyDigest: actualDigest,
    datasetId: study.data.id,
    gameId: study.profile.gameId,
    rulesVersion: study.profile.rulesVersion,
    metricId: study.profile.metric.id,
    group: study.profile.metric.group,
    unit: study.profile.metric.unit,
    source: study.data.source,
    trustedBuiltin,
    evaluationMode: trustedBuiltin ? "trusted-simulator" : "hypothesis-only",
  };
}

function toCompactTunable(
  tunable: Study["profile"]["tunables"][number],
): CompactTunable {
  return {
    id: tunable.id,
    current: tunable.current,
    min: tunable.min,
    max: tunable.max,
    step: tunable.step,
  };
}

function extractStartSeed(reservation: unknown): number {
  if (typeof reservation === "number" && Number.isInteger(reservation)) {
    return reservation;
  }
  if (reservation !== null && typeof reservation === "object") {
    const record = reservation as Record<string, unknown>;
    for (const field of ["startSeed", "seed", "nextSeed"] as const) {
      const candidate = record[field];
      if (typeof candidate === "number" && Number.isInteger(candidate)) {
        return candidate;
      }
    }
  }
  throw new Error("Holdout reservation did not return an integer startSeed.");
}

async function assessEditInternal(
  input: StudyEditInput,
): Promise<InternalAssessment> {
  let safeKey: string;
  try {
    safeKey = validateStudyKey(input.studyKey);
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }

  if (
    typeof input.expectedStudyDigest !== "string" ||
    input.expectedStudyDigest.trim().length === 0
  ) {
    return {
      ok: false,
      reason: "expectedStudyDigest must be a non-empty study digest string.",
    };
  }

  if (
    !input.edit ||
    typeof input.edit.id !== "string" ||
    input.edit.id.trim().length === 0 ||
    typeof input.edit.from !== "number" ||
    typeof input.edit.to !== "number" ||
    !Number.isFinite(input.edit.from) ||
    !Number.isFinite(input.edit.to)
  ) {
    return {
      ok: false,
      reason: "edit must specify a tunable id and finite numeric from/to values.",
    };
  }

  let study: Study;
  try {
    study = await loadCanonicalStudy(safeKey);
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }

  const actualDigest = studyDigest(study);
  if (input.expectedStudyDigest !== actualDigest) {
    return {
      ok: false,
      reason: `Study digest mismatch for "${safeKey}": expected ${input.expectedStudyDigest}, actual ${actualDigest}. Re-inspect the study before retrying.`,
    };
  }

  const canonicalEdit: Edit = {
    id: input.edit.id,
    from: input.edit.from,
    to: input.edit.to,
  };

  const matchedTunable = study.profile.tunables.find(
    (item) => item.id === canonicalEdit.id,
  );
  if (!matchedTunable) {
    return {
      ok: false,
      reason: `Unknown tunable "${canonicalEdit.id}" in study "${safeKey}".`,
    };
  }

  if (canonicalEdit.from !== matchedTunable.current) {
    return {
      ok: false,
      reason: `Baseline mismatch for tunable "${canonicalEdit.id}": edit.from (${canonicalEdit.from}) must exactly match current value (${matchedTunable.current}).`,
    };
  }

  try {
    checkEdit(study, canonicalEdit);
  } catch (error) {
    return { ok: false, reason: errorMessage(error) };
  }

  if (canonicalEdit.to === canonicalEdit.from) {
    return {
      ok: false,
      reason: `Edit for tunable "${canonicalEdit.id}" must change the value from ${canonicalEdit.from}.`,
    };
  }

  const trustedBuiltin = isTrustedBuiltinStudy(safeKey, study, actualDigest);
  return {
    ok: true,
    studyKey: safeKey,
    study,
    studyDigest: actualDigest,
    tunable: toCompactTunable(matchedTunable),
    edit: canonicalEdit,
    trustedBuiltin,
    evaluationMode: trustedBuiltin ? "trusted-simulator" : "hypothesis-only",
  };
}

export async function inspectStudy(key: string): Promise<InspectStudyResult> {
  const safeKey = validateStudyKey(key);
  const study = await loadCanonicalStudy(safeKey);
  const actualDigest = studyDigest(study);
  const rawSummary = summarize(study);
  const trustedBuiltin = isTrustedBuiltinStudy(safeKey, study, actualDigest);

  return {
    scopeLabel: `${study.profile.gameId} · rules ${study.profile.rulesVersion} · ${study.data.id} (${study.data.source})`,
    studyKey: safeKey,
    studyDigest: actualDigest,
    profile: {
      gameId: study.profile.gameId,
      rulesVersion: study.profile.rulesVersion,
      metric: {
        id: study.profile.metric.id,
        unit: study.profile.metric.unit,
        group: study.profile.metric.group,
        target: [
          study.profile.metric.target[0],
          study.profile.metric.target[1],
        ],
        minSamples: study.profile.metric.minSamples,
      },
      tunables: study.profile.tunables.map(toCompactTunable),
    },
    provenance: buildProvenance(safeKey, study, actualDigest, trustedBuiltin),
    summary: {
      state: rawSummary.state,
      mean: rawSummary.mean,
      sampleCount: rawSummary.sampleCount,
      missing: rawSummary.missing,
      totalRows: rawSummary.totalRows,
      group: rawSummary.group,
      unit: rawSummary.unit,
      target: [rawSummary.target[0], rawSummary.target[1]],
      source: rawSummary.source,
    },
    limits: [
      "Compact inspection only: raw match rows are never returned.",
      "Trial edits require explicit per-call user approval and never perform automatic live writes.",
      trustedBuiltin
        ? "Exact builtin simulated study matched; approved edits can reserve a holdout for trusted simulation."
        : "No trusted builtin simulator matches this study key, source, and digest; approved edits will return hypothesis-only results.",
    ],
  };
}

export async function assessEdit(
  input: StudyEditInput,
): Promise<AssessEditResult> {
  const assessment = await assessEditInternal(input);
  if (!assessment.ok) {
    return assessment;
  }
  return {
    ok: true,
    studyKey: assessment.studyKey,
    studyDigest: assessment.studyDigest,
    gameId: assessment.study.profile.gameId,
    rulesVersion: assessment.study.profile.rulesVersion,
    metricId: assessment.study.profile.metric.id,
    source: assessment.study.data.source,
    tunable: assessment.tunable,
    edit: assessment.edit,
    trustedEvaluationAvailable: assessment.trustedBuiltin,
    evaluationMode: assessment.evaluationMode,
  };
}

export async function applyApprovedEdit(
  input: StudyEditInput,
  sessionId: string,
): Promise<ApplyApprovedEditResult> {
  if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
    throw new Error(
      "A non-empty sessionId is required to execute an approved study edit.",
    );
  }

  const assessment = await assessEditInternal(input);
  if (!assessment.ok) {
    throw new Error(`Approved edit recheck failed: ${assessment.reason}`);
  }

  const {
    studyKey,
    study,
    studyDigest: actualDigest,
    tunable,
    edit,
    trustedBuiltin,
  } = assessment;

  const receipt = approvalDigest(study, sessionId, edit);
  const rawSummary = summarize(study);

  let trial: Trial | null = null;
  let state: TrialOutcomeState = "hypothesis-only";
  let decision: string;
  const limits: string[] = [
    "No automatic live writes were performed; game configuration and study data remain unchanged.",
    "Approval receipt authorizes only this exact canonical study digest, session, and single tunable edit.",
  ];

  if (trustedBuiltin) {
    const reservation: unknown = await reserveHoldout(study);
    const startSeed = extractStartSeed(reservation);
    trial = evaluateTrusted(study, edit, startSeed);
    if (trial === null) {
      state = "hypothesis-only";
      decision =
        "Hypothesis only: trusted simulator adapter returned no trial result; keep current baseline (no live writes performed).";
      limits.push(
        "Trusted simulator adapter returned null for this study and edit; outcome cannot be validated or failed.",
      );
    } else if (trial.passed) {
      state = "validated";
      decision =
        "The candidate passed this simulator's checks on fresh matched seeds. Review it in a playtest before changing the game.";
      limits.push(
        `Holdout trial covers simulated seeds ${trial.startSeed}..${trial.endSeed} (${trial.sampleCountPerArm} per arm) and does not replace live playtest verification.`,
      );
    } else {
      state = "failed";
      decision =
        "Candidate failed reserved holdout simulation; keep current baseline (no live writes performed).";
      limits.push(
        `Holdout trial failed on simulated seeds ${trial.startSeed}..${trial.endSeed} (${trial.sampleCountPerArm} per arm).`,
      );
    }
  } else {
    state = "hypothesis-only";
    limits.push("Historical match data describes the sampled group and rules version. Cohort or version changes can explain a difference; it is not the measured effect of this edit.");
    decision =
      "Hypothesis only: trusted holdout simulation is unavailable for this study; manual playtest required (no live writes performed).";
    if (!isBuiltinStudyKey(studyKey)) {
      limits.push(
        `Study key "${studyKey}" is not a trusted builtin key; no holdout was reserved and evaluateTrusted was not called.`,
      );
    } else if (study.data.source !== "simulated") {
      limits.push(
        `Study data source is "${study.data.source}" (not "simulated"); no holdout was reserved and evaluateTrusted was not called.`,
      );
    } else {
      limits.push(
        `Study digest does not match the canonical builtin "${studyKey}" digest; no holdout was reserved and evaluateTrusted was not called.`,
      );
    }
  }

  if (rawSummary.missing > 0) {
    limits.push(
      `Baseline dataset contains ${rawSummary.missing} missing metric value(s) across ${rawSummary.totalRows} total rows.`,
    );
  }

  const provenance = buildProvenance(
    studyKey,
    study,
    actualDigest,
    trustedBuiltin,
  );

  return {
    state,
    decision,
    receipt,
    provenance: {
      ...provenance,
      sessionId,
      approvalReceipt: receipt,
      liveWritePerformed: false,
    },
    counts: {
      baselineSampleCount: rawSummary.sampleCount,
      baselineMissing: rawSummary.missing,
      baselineTotalRows: rawSummary.totalRows,
      minSamples: study.profile.metric.minSamples,
      trialSampleCountPerArm: trial ? trial.sampleCountPerArm : 0,
    },
    target: {
      metricId: study.profile.metric.id,
      group: study.profile.metric.group,
      unit: study.profile.metric.unit,
      range: [
        study.profile.metric.target[0],
        study.profile.metric.target[1],
      ],
      minSamples: study.profile.metric.minSamples,
      baselineState: rawSummary.state,
      baselineMean: rawSummary.mean,
    },
    change: {
      tunableId: edit.id,
      from: edit.from,
      to: edit.to,
      delta: Number((edit.to - edit.from).toPrecision(12)),
      bounds: {
        min: tunable.min,
        max: tunable.max,
        step: tunable.step,
      },
    },
    trial,
    limits,
  };
}
