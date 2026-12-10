import { createHash } from "node:crypto";
import { z } from "zod";

export const MAX_ROWS = 50_000;
export const MAX_TUNABLES = 64;
const MAX_ID_LENGTH = 64;
const MAX_UNIT_LENGTH = 32;
const MAX_NOTE_LENGTH = 256;
const MAX_ERROR_ISSUES = 5;
const MAX_ERROR_MESSAGE_LENGTH = 512;
const MAX_ISSUE_MESSAGE_LENGTH = 120;

const IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const UNIT_RE = /^[A-Za-z0-9%](?:[A-Za-z0-9%._/\- ]{0,30}[A-Za-z0-9%])?$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export type Study = {
  schemaVersion: 1;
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
    tunables: {
      id: string;
      current: number;
      min: number;
      max: number;
      step: number;
    }[];
  };
  data: {
    id: string;
    gameId: string;
    rulesVersion: string;
    metricId: string;
    source: "observed" | "simulated";
    rows: {
      matchId: string;
      group: string;
      value: number | null;
      seed?: number;
    }[];
  };
};

export type Edit = {
  id: string;
  from: number;
  to: number;
};

export type Trial = {
  before: number;
  after: number;
  sampleCountPerArm: number;
  passed: boolean;
  startSeed: number;
  endSeed: number;
  source: "simulated";
  note: string;
};

export type StudySummary = {
  state: "insufficient" | "on-target" | "off-target";
  mean: number | null;
  sampleCount: number;
  missing: number;
  totalRows: number;
  group: string;
  unit: string;
  target: [number, number];
  source: "observed" | "simulated";
};

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function clampText(text: string, maxLength: number): string {
  const sanitized = text.replace(/[\u0000-\u001F\u007F]+/g, " ").trim();
  if (sanitized.length <= maxLength) {
    return sanitized;
  }
  return `${sanitized.slice(0, Math.max(0, maxLength - 3))}...`;
}

function formatZodIssues(prefix: string, issues: readonly z.core.$ZodIssue[]): Error {
  const rendered: string[] = [];
  const limit = Math.min(issues.length, MAX_ERROR_ISSUES);

  for (let i = 0; i < limit; i += 1) {
    const issue = issues[i];
    if (issue === undefined) {
      continue;
    }
    const path =
      issue.path.length > 0
        ? clampText(issue.path.map((part) => String(part)).join("."), 64)
        : "root";
    const rawMessage =
      issue.code === "unrecognized_keys"
        ? "Unrecognized field(s) are not allowed"
        : issue.message;
    const message = clampText(rawMessage, MAX_ISSUE_MESSAGE_LENGTH);
    rendered.push(`${path}: ${message}`);
  }

  const remaining = issues.length - limit;
  const suffix = remaining > 0 ? ` (+${remaining} more)` : "";
  const full = `${prefix}: ${rendered.join("; ")}${suffix}`;
  return new Error(clampText(full, MAX_ERROR_MESSAGE_LENGTH));
}

function createBoundedError(message: string): Error {
  return new Error(clampText(message, MAX_ERROR_MESSAGE_LENGTH));
}

function fpBoundTolerance(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  const scale = Math.max(Math.abs(value), Math.abs(min), Math.abs(max), step);
  return Math.min(step * 1e-6, 64 * Number.EPSILON * scale);
}

function stepGridTolerance(value: number, origin: number, step: number): number {
  const scale = Math.max(Math.abs(value), Math.abs(origin), step);
  return Math.min(
    step * 1e-6,
    Math.max(step * 1e-9, 64 * Number.EPSILON * scale),
  );
}

function isOnStepGrid(value: number, origin: number, step: number): boolean {
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(origin) ||
    !Number.isFinite(step) ||
    step <= 0
  ) {
    return false;
  }
  const rawSteps = (value - origin) / step;
  if (!Number.isFinite(rawSteps)) {
    return false;
  }
  const nearestStep = Math.round(rawSteps);
  if (nearestStep < 0 || !Number.isSafeInteger(nearestStep)) {
    return false;
  }
  const expected = origin + nearestStep * step;
  if (!Number.isFinite(expected)) {
    return false;
  }
  const tol = stepGridTolerance(value, origin, step);
  return Math.abs(value - expected) <= tol;
}

const finiteNumberSchema = z
  .number()
  .refine((n) => Number.isFinite(n), {
    message: "Expected a finite number",
  });

const positiveSafeIntSchema = finiteNumberSchema
  .int()
  .min(1)
  .refine((n) => Number.isSafeInteger(n), {
    message: "Expected a positive safe integer",
  });

const nonNegativeSafeIntSchema = finiteNumberSchema
  .int()
  .min(0)
  .refine((n) => Number.isSafeInteger(n), {
    message: "Expected a non-negative safe integer",
  });

const identifierSchema = z
  .string()
  .min(1, "Identifier must not be empty")
  .max(MAX_ID_LENGTH, `Identifier must be at most ${MAX_ID_LENGTH} characters`)
  .refine((s) => IDENTIFIER_RE.test(s) && !s.includes("..") && !s.endsWith("."), {
    message:
      "Identifier must be a pseudonymous ASCII token using letters, digits, '.', '_', or '-'",
  });

const unitSchema = z
  .string()
  .min(1, "Unit must not be empty")
  .max(MAX_UNIT_LENGTH, `Unit must be at most ${MAX_UNIT_LENGTH} characters`)
  .refine(
    (s) =>
      UNIT_RE.test(s) &&
      !CONTROL_CHARS_RE.test(s) &&
      !s.includes("..") &&
      !s.includes("//") &&
      !s.includes("  "),
    {
      message: "Unit must be a short safe unit label without control characters",
    },
  );

const noteSchema = z
  .string()
  .max(MAX_NOTE_LENGTH, `Note must be at most ${MAX_NOTE_LENGTH} characters`)
  .refine((s) => !CONTROL_CHARS_RE.test(s), {
    message: "Note must not contain control characters",
  });

const sourceSchema = z.enum(["observed", "simulated"]);

const metricSchema = z
  .strictObject({
    id: identifierSchema,
    unit: unitSchema,
    group: identifierSchema,
    target: z.tuple([finiteNumberSchema, finiteNumberSchema]),
    minSamples: positiveSafeIntSchema,
  })
  .superRefine((metric, ctx) => {
    const [low, high] = metric.target;
    if (low > high) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: "Target lower bound must not exceed upper bound",
      });
    }
  });

const tunableSchema = z
  .strictObject({
    id: identifierSchema,
    current: finiteNumberSchema,
    min: finiteNumberSchema,
    max: finiteNumberSchema,
    step: finiteNumberSchema,
  })
  .superRefine((tunable, ctx) => {
    if (tunable.step <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["step"],
        message: "Tunable step must be greater than 0",
      });
      return;
    }

    if (tunable.min >= tunable.max) {
      ctx.addIssue({
        code: "custom",
        path: ["min"],
        message: "Tunable min must be strictly less than max",
      });
      return;
    }

    if (tunable.min + tunable.step <= tunable.min) {
      ctx.addIssue({
        code: "custom",
        path: ["step"],
        message: "Tunable step is too small to advance from min",
      });
      return;
    }

    const span = tunable.max - tunable.min;
    const rangeTol = fpBoundTolerance(
      tunable.max,
      tunable.min,
      tunable.max,
      tunable.step,
    );

    if (!Number.isFinite(span) || span + rangeTol < tunable.step) {
      ctx.addIssue({
        code: "custom",
        path: ["max"],
        message: "Tunable range must accommodate at least one step from min",
      });
      return;
    }

    const maxSteps = span / tunable.step;
    if (!Number.isFinite(maxSteps) || Math.round(maxSteps) > Number.MAX_SAFE_INTEGER) {
      ctx.addIssue({
        code: "custom",
        path: ["step"],
        message: "Tunable grid step count exceeds safe integer precision",
      });
      return;
    }

    const currentBoundTol = fpBoundTolerance(
      tunable.current,
      tunable.min,
      tunable.max,
      tunable.step,
    );

    if (
      tunable.current < tunable.min - currentBoundTol ||
      tunable.current > tunable.max + currentBoundTol
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["current"],
        message: "Tunable current value must lie within [min, max]",
      });
      return;
    }

    if (!isOnStepGrid(tunable.current, tunable.min, tunable.step)) {
      ctx.addIssue({
        code: "custom",
        path: ["current"],
        message: "Tunable current value must align with the min-origin step grid",
      });
    }
  });

const rowSchema = z.strictObject({
  matchId: identifierSchema,
  group: identifierSchema,
  value: finiteNumberSchema.nullable(),
  seed: nonNegativeSafeIntSchema.optional(),
});

const profileSchema = z
  .strictObject({
    gameId: identifierSchema,
    rulesVersion: identifierSchema,
    metric: metricSchema,
    tunables: z
      .array(tunableSchema)
      .max(MAX_TUNABLES, `Profile must have at most ${MAX_TUNABLES} tunables`),
  })
  .superRefine((profile, ctx) => {
    const seenIds = new Set<string>();
    for (let i = 0; i < profile.tunables.length; i += 1) {
      const tunable = profile.tunables[i];
      if (tunable === undefined) {
        continue;
      }
      if (seenIds.has(tunable.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["tunables", i, "id"],
          message: "Duplicate tunable id",
        });
      } else {
        seenIds.add(tunable.id);
      }
    }
  });

const dataSchema = z
  .strictObject({
    id: identifierSchema,
    gameId: identifierSchema,
    rulesVersion: identifierSchema,
    metricId: identifierSchema,
    source: sourceSchema,
    rows: z
      .array(rowSchema)
      .max(MAX_ROWS, `Dataset must have at most ${MAX_ROWS} rows`),
  })
  .superRefine((data, ctx) => {
    const seenPairs = new Set<string>();
    for (let i = 0; i < data.rows.length; i += 1) {
      const row = data.rows[i];
      if (row === undefined) {
        continue;
      }
      const key = `${row.matchId}\0${row.group}`;
      if (seenPairs.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["rows", i],
          message: "Duplicate (matchId, group) entry",
        });
      } else {
        seenPairs.add(key);
      }
    }
  });

export const StudySchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    profile: profileSchema,
    data: dataSchema,
  })
  .superRefine((study, ctx) => {
    if (study.data.gameId !== study.profile.gameId) {
      ctx.addIssue({
        code: "custom",
        path: ["data", "gameId"],
        message: "Data gameId must match profile gameId",
      });
    }
    if (study.data.rulesVersion !== study.profile.rulesVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["data", "rulesVersion"],
        message: "Data rulesVersion must match profile rulesVersion",
      });
    }
    if (study.data.metricId !== study.profile.metric.id) {
      ctx.addIssue({
        code: "custom",
        path: ["data", "metricId"],
        message: "Data metricId must match profile metric id",
      });
    }
  });

export const EditSchema = z.strictObject({
  id: identifierSchema,
  from: finiteNumberSchema,
  to: finiteNumberSchema,
});

export const TrialSchema = z
  .strictObject({
    before: finiteNumberSchema,
    after: finiteNumberSchema,
    sampleCountPerArm: positiveSafeIntSchema,
    passed: z.boolean(),
    startSeed: nonNegativeSafeIntSchema,
    endSeed: nonNegativeSafeIntSchema,
    source: z.literal("simulated"),
    note: noteSchema,
  })
  .superRefine((trial, ctx) => {
    if (trial.startSeed > trial.endSeed) {
      ctx.addIssue({
        code: "custom",
        path: ["startSeed"],
        message: "Trial startSeed must not exceed endSeed",
      });
    }
  });

export function parseStudy(raw: unknown): Study {
  const result = StudySchema.safeParse(raw);
  if (!result.success) {
    throw formatZodIssues("Invalid study", result.error.issues);
  }

  const parsed = result.data;
  const [targetLow, targetHigh] = parsed.profile.metric.target;

  const tunables: Study["profile"]["tunables"] = parsed.profile.tunables.map(
    (t) => ({
      id: t.id,
      current: normalizeZero(t.current),
      min: normalizeZero(t.min),
      max: normalizeZero(t.max),
      step: normalizeZero(t.step),
    }),
  );

  const rows: Study["data"]["rows"] = parsed.data.rows.map((r) => {
    const value = r.value === null ? null : normalizeZero(r.value);
    if (r.seed === undefined) {
      return {
        matchId: r.matchId,
        group: r.group,
        value,
      };
    }
    return {
      matchId: r.matchId,
      group: r.group,
      value,
      seed: normalizeZero(r.seed),
    };
  });

  return {
    schemaVersion: parsed.schemaVersion,
    profile: {
      gameId: parsed.profile.gameId,
      rulesVersion: parsed.profile.rulesVersion,
      metric: {
        id: parsed.profile.metric.id,
        unit: parsed.profile.metric.unit,
        group: parsed.profile.metric.group,
        target: [normalizeZero(targetLow), normalizeZero(targetHigh)],
        minSamples: normalizeZero(parsed.profile.metric.minSamples),
      },
      tunables,
    },
    data: {
      id: parsed.data.id,
      gameId: parsed.data.gameId,
      rulesVersion: parsed.data.rulesVersion,
      metricId: parsed.data.metricId,
      source: parsed.data.source,
      rows,
    },
  };
}

function parseEdit(raw: unknown): Edit {
  const result = EditSchema.safeParse(raw);
  if (!result.success) {
    throw formatZodIssues("Invalid edit", result.error.issues);
  }
  return {
    id: result.data.id,
    from: normalizeZero(result.data.from),
    to: normalizeZero(result.data.to),
  };
}

function parseSessionId(raw: unknown): string {
  const result = identifierSchema.safeParse(raw);
  if (!result.success) {
    throw formatZodIssues("Invalid sessionId", result.error.issues);
  }
  return result.data;
}

export function summarize(study: Study): StudySummary {
  const parsed = parseStudy(study);
  const { group, unit, target, minSamples } = parsed.profile.metric;
  const [targetLow, targetHigh] = target;

  let sampleCount = 0;
  let missing = 0;
  let sum = 0;
  let compensation = 0;
  let runningMean = 0;

  for (const row of parsed.data.rows) {
    if (row.group !== group) {
      continue;
    }
    if (row.value === null) {
      missing += 1;
      continue;
    }
    sampleCount += 1;
    const nextSum = sum + row.value;
    if (Math.abs(sum) >= Math.abs(row.value)) {
      compensation += sum - nextSum + row.value;
    } else {
      compensation += row.value - nextSum + sum;
    }
    sum = nextSum;
    runningMean += row.value / sampleCount - runningMean / sampleCount;
  }

  let mean: number | null = null;
  if (sampleCount > 0) {
    const compensatedMean = (sum + compensation) / sampleCount;
    mean = normalizeZero(
      Number.isFinite(compensatedMean) ? compensatedMean : runningMean,
    );
  }

  let state: StudySummary["state"];
  if (sampleCount < minSamples || mean === null) {
    state = "insufficient";
  } else if (mean >= targetLow && mean <= targetHigh) {
    state = "on-target";
  } else {
    state = "off-target";
  }

  return {
    state,
    mean,
    sampleCount,
    missing,
    totalRows: parsed.data.rows.length,
    group,
    unit,
    target: [targetLow, targetHigh],
    source: parsed.data.source,
  };
}

export function checkEdit(study: Study, edit: Edit): void {
  const parsedStudy = parseStudy(study);
  const parsedEdit = parseEdit(edit);
  const summary = summarize(parsedStudy);

  if (summary.state !== "off-target") {
    throw createBoundedError(
      `Edit rejected: study state is "${summary.state}"; edits are only permitted when "off-target"`,
    );
  }

  const tunable = parsedStudy.profile.tunables.find(
    (entry) => entry.id === parsedEdit.id,
  );
  if (tunable === undefined) {
    throw createBoundedError(
      `Edit rejected: tunable "${parsedEdit.id}" does not exist in study profile`,
    );
  }

  const boundTol = fpBoundTolerance(
    parsedEdit.from,
    tunable.min,
    tunable.max,
    tunable.step,
  );

  if (Math.abs(parsedEdit.from - tunable.current) > boundTol) {
    throw createBoundedError(
      `Edit rejected: "from" value does not match current value of tunable "${tunable.id}"`,
    );
  }

  const toGridTol = stepGridTolerance(parsedEdit.to, tunable.min, tunable.step);
  if (Math.abs(parsedEdit.to - tunable.current) <= toGridTol) {
    throw createBoundedError(
      `Edit rejected: "to" value must differ from current value of tunable "${tunable.id}"`,
    );
  }

  const toBoundTol = fpBoundTolerance(
    parsedEdit.to,
    tunable.min,
    tunable.max,
    tunable.step,
  );
  if (
    parsedEdit.to < tunable.min - toBoundTol ||
    parsedEdit.to > tunable.max + toBoundTol
  ) {
    throw createBoundedError(
      `Edit rejected: "to" value is outside allowed range for tunable "${tunable.id}"`,
    );
  }

  if (!isOnStepGrid(parsedEdit.to, tunable.min, tunable.step)) {
    throw createBoundedError(
      `Edit rejected: "to" value does not align with min-origin step grid for tunable "${tunable.id}"`,
    );
  }
}

function canonicalJson(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw createBoundedError("Cannot canonicalize non-finite number");
    }
    return JSON.stringify(normalizeZero(value));
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalJson(item));
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort(compareCodeUnits);
    const entries: string[] = [];
    for (const key of keys) {
      const entryValue = record[key];
      if (entryValue === undefined) {
        continue;
      }
      entries.push(`${JSON.stringify(key)}:${canonicalJson(entryValue)}`);
    }
    return `{${entries.join(",")}}`;
  }
  throw createBoundedError("Unsupported value in canonical serialization");
}

function sha256Hex(payload: string): string {
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

function normalizeStudyForDigest(study: Study): Study {
  const tunables: Study["profile"]["tunables"] = [...study.profile.tunables]
    .sort((a, b) => compareCodeUnits(a.id, b.id))
    .map((t) => ({
      id: t.id,
      current: normalizeZero(t.current),
      min: normalizeZero(t.min),
      max: normalizeZero(t.max),
      step: normalizeZero(t.step),
    }));

  const rows: Study["data"]["rows"] = [...study.data.rows]
    .sort((a, b) => {
      const matchCmp = compareCodeUnits(a.matchId, b.matchId);
      return matchCmp !== 0 ? matchCmp : compareCodeUnits(a.group, b.group);
    })
    .map((r) => {
      const value = r.value === null ? null : normalizeZero(r.value);
      if (r.seed === undefined) {
        return {
          matchId: r.matchId,
          group: r.group,
          value,
        };
      }
      return {
        matchId: r.matchId,
        group: r.group,
        value,
        seed: normalizeZero(r.seed),
      };
    });

  const [targetLow, targetHigh] = study.profile.metric.target;

  return {
    schemaVersion: study.schemaVersion,
    profile: {
      gameId: study.profile.gameId,
      rulesVersion: study.profile.rulesVersion,
      metric: {
        id: study.profile.metric.id,
        unit: study.profile.metric.unit,
        group: study.profile.metric.group,
        target: [normalizeZero(targetLow), normalizeZero(targetHigh)],
        minSamples: normalizeZero(study.profile.metric.minSamples),
      },
      tunables,
    },
    data: {
      id: study.data.id,
      gameId: study.data.gameId,
      rulesVersion: study.data.rulesVersion,
      metricId: study.data.metricId,
      source: study.data.source,
      rows,
    },
  };
}

export function studyDigest(study: Study): string {
  const parsed = parseStudy(study);
  const normalized = normalizeStudyForDigest(parsed);
  return sha256Hex(
    canonicalJson({
      domain: "playtestforge.study.v1",
      study: normalized,
    }),
  );
}

export function approvalDigest(
  study: Study,
  sessionId: string,
  edit: Edit,
): string {
  const digest = studyDigest(study);
  const parsedSessionId = parseSessionId(sessionId);
  const parsedEdit = parseEdit(edit);

  return sha256Hex(
    canonicalJson({
      domain: "playtestforge.approval.v1",
      studyDigest: digest,
      sessionId: parsedSessionId,
      edit: {
        id: parsedEdit.id,
        from: normalizeZero(parsedEdit.from),
        to: normalizeZero(parsedEdit.to),
      },
    }),
  );
}
