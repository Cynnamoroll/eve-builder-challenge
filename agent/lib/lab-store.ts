import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  PatchRevisionRecord,
  RecordedReplayBundle,
  SimulationSummary,
} from "../../shared/contracts";

export interface PersistedLabStore {
  latestExploration: SimulationSummary | null;
  revisions: PatchRevisionRecord[];
  usedValidationSeeds: number[];
}

const EMPTY_STORE: PersistedLabStore = {
  latestExploration: null,
  revisions: [],
  usedValidationSeeds: [],
};

function getStorePath(): string {
  const base = process.env.VERCEL
    ? path.join(os.tmpdir(), "playtestforge-data")
    : path.join(process.cwd(), ".playtestforge-data");
  return path.join(base, "lab-state.json");
}

export function getRecordedReplayPath(): string {
  return path.join(process.cwd(), "shared", "recorded-replay.json");
}

export async function readLabStore(): Promise<PersistedLabStore> {
  try {
    const raw = await fs.readFile(getStorePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedLabStore>;
    return {
      latestExploration: parsed.latestExploration ?? null,
      revisions: Array.isArray(parsed.revisions) ? parsed.revisions : [],
      usedValidationSeeds: Array.isArray(parsed.usedValidationSeeds) ? parsed.usedValidationSeeds : [],
    };
  } catch {
    return { ...EMPTY_STORE, revisions: [], usedValidationSeeds: [] };
  }
}

export async function writeLabStore(store: PersistedLabStore): Promise<void> {
  const filePath = getStorePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(store, null, 2), "utf8");
}

export async function recordExploration(summary: SimulationSummary): Promise<PersistedLabStore> {
  const store = await readLabStore();
  const next: PersistedLabStore = {
    ...store,
    latestExploration: summary,
  };
  await writeLabStore(next);
  return next;
}

export async function recordRevision(
  revision: PatchRevisionRecord,
  validationStartSeed?: number,
): Promise<PersistedLabStore> {
  const store = await readLabStore();
  const usedSeeds = new Set(store.usedValidationSeeds);
  if (typeof validationStartSeed === "number") {
    usedSeeds.add(validationStartSeed);
  }
  const existingIdx = store.revisions.findIndex((r) => r.revisionId === revision.revisionId);
  const revisions = [...store.revisions];
  if (existingIdx >= 0) {
    revisions[existingIdx] = revision;
  } else {
    revisions.unshift(revision);
  }
  const next: PersistedLabStore = {
    ...store,
    revisions: revisions.slice(0, 25),
    usedValidationSeeds: Array.from(usedSeeds),
  };
  await writeLabStore(next);
  return next;
}

export async function readRecordedReplayBundle(): Promise<RecordedReplayBundle | null> {
  try {
    const raw = await fs.readFile(getRecordedReplayPath(), "utf8");
    const parsed = JSON.parse(raw) as RecordedReplayBundle;
    if (parsed && parsed.isRecordedReplay === true) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
