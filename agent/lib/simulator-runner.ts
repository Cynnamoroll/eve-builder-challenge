import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type {
  ArchetypeId,
  BalancePatch,
  GameCatalog,
  MatchReplayTrace,
  PairedValidationReport,
  SimulationSummary,
  SplitKind,
} from "../../shared/contracts";

const execFileAsync = promisify(execFile);

export class GameSimulatorUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GameSimulatorUnavailableError";
  }
}

export function getProjectRoot(): string {
  return process.cwd();
}

export function getSimulatorCliPath(): string {
  return path.join(getProjectRoot(), "game", "cli.ts");
}

async function ensureCliExists(): Promise<string> {
  const cliPath = getSimulatorCliPath();
  try {
    await fs.access(cliPath);
    return cliPath;
  } catch {
    throw new GameSimulatorUnavailableError(
      `Fixed simulator executable not found at ${cliPath}. Waiting for game/ implementation.`,
    );
  }
}

async function runCliJson<T>(args: string[], timeoutMs = 120_000): Promise<{ data: T; durationMs: number; executable: string }> {
  const cliPath = await ensureCliExists();
  const started = Date.now();
  const fullArgs = [cliPath, ...args];

  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, fullArgs, {
      cwd: getProjectRoot(),
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      env: {
        ...process.env,
        NODE_NO_WARNINGS: "1",
      },
    });
    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new Error(`Simulator produced empty stdout. stderr: ${stderr.trim()}`);
    }
    const parsed = JSON.parse(trimmed) as T;
    return {
      data: parsed,
      durationMs: Date.now() - started,
      executable: `node game/cli.ts ${args[0] ?? ""}`.trim(),
    };
  } catch (err) {
    if (err instanceof GameSimulatorUnavailableError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Simulator execution failed (${args.join(" ")}): ${msg}`);
  }
}

async function withTempPatchFile<T>(
  patch: BalancePatch | null | undefined,
  fn: (patchFile: string | null) => Promise<T>,
): Promise<T> {
  if (!patch) return fn(null);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "playtestforge-patch-"));
  const patchFile = path.join(tmpDir, "patch.json");
  try {
    await fs.writeFile(patchFile, JSON.stringify(patch, null, 2), "utf8");
    return await fn(patchFile);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function isSimulatorAvailable(): Promise<{ ready: boolean; error?: string }> {
  try {
    await ensureCliExists();
    return { ready: true };
  } catch (err) {
    return { ready: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function loadGameCatalog(): Promise<GameCatalog> {
  const { data } = await runCliJson<GameCatalog>(["catalog"], 30_000);
  return data;
}

export async function runExplorationSimulation(options: {
  split?: SplitKind;
  startSeed?: number;
  pairCount?: number;
  patch?: BalancePatch | null;
  reusedSplit?: boolean;
} = {}): Promise<SimulationSummary> {
  const split = options.split ?? "exploration";
  const startSeed = options.startSeed ?? 1;
  const pairCount = options.pairCount ?? 200;

  return withTempPatchFile(options.patch, async (patchFile) => {
    const args = [
      "simulate",
      "--split",
      split,
      "--start-seed",
      String(startSeed),
      "--pairs",
      String(pairCount),
    ];
    if (patchFile) {
      args.push("--patch-file", patchFile);
    }
    if (options.reusedSplit) {
      args.push("--reused-split");
    }
    const { data, durationMs, executable } = await runCliJson<SimulationSummary>(args);
    return {
      ...data,
      executionProvenance: {
        ...data.executionProvenance,
        mode: process.env.VERCEL ? "vercel_sandbox" : "local_simulator",
        executable,
        durationMs: data.executionProvenance?.durationMs ?? durationMs,
      },
    };
  });
}

export async function runPairedValidationSimulation(options: {
  patch: BalancePatch;
  split?: "validation" | "retune_validation";
  startSeed?: number;
  pairCount?: number;
  reusedSplit?: boolean;
}): Promise<PairedValidationReport> {
  const split = options.split ?? "validation";
  const startSeed = options.startSeed ?? (split === "retune_validation" ? 20001 : 10001);
  const pairCount = options.pairCount ?? 200;

  return withTempPatchFile(options.patch, async (patchFile) => {
    if (!patchFile) {
      throw new Error("Patch is required for paired validation.");
    }
    const args = [
      "validate",
      "--split",
      split,
      "--start-seed",
      String(startSeed),
      "--pairs",
      String(pairCount),
      "--patch-file",
      patchFile,
    ];
    if (options.reusedSplit) {
      args.push("--reused-split");
    }
    const { data, durationMs, executable } = await runCliJson<PairedValidationReport>(args);
    const mode = process.env.VERCEL ? "vercel_sandbox" : "local_simulator";
    return {
      ...data,
      baseline: {
        ...data.baseline,
        executionProvenance: {
          ...data.baseline.executionProvenance,
          mode,
          executable,
          durationMs: data.baseline.executionProvenance?.durationMs ?? durationMs,
        },
      },
      patched: {
        ...data.patched,
        executionProvenance: {
          ...data.patched.executionProvenance,
          mode,
          executable,
          durationMs: data.patched.executionProvenance?.durationMs ?? durationMs,
        },
      },
      artifacts: null,
    };
  });
}

export async function runSingleReplay(options: {
  seed: number;
  deckA: ArchetypeId;
  deckB: ArchetypeId;
  swap?: 0 | 1;
  patch?: BalancePatch | null;
}): Promise<MatchReplayTrace> {
  return withTempPatchFile(options.patch, async (patchFile) => {
    const args = [
      "replay",
      "--seed",
      String(options.seed),
      "--deck-a",
      options.deckA,
      "--deck-b",
      options.deckB,
      "--swap",
      String(options.swap ?? 0),
    ];
    if (patchFile) {
      args.push("--patch-file", patchFile);
    }
    const { data } = await runCliJson<MatchReplayTrace>(args, 30_000);
    return data;
  });
}
