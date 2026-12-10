#!/usr/bin/env node
import { promises as fs } from "node:fs";
import type { Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { summarize } from "../shared/balance-study.ts";
import {
  importStudy,
  loadStudy,
  MAX_STUDY_BYTES,
  StudyStoreError,
} from "../agent/lib/study-store.ts";

class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

interface ZodIssueLike {
  code?: unknown;
  path?: unknown;
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function formatSafeZodError(err: unknown): string | null {
  if (
    !(err instanceof Error) ||
    err.name !== "ZodError" ||
    !("issues" in err) ||
    !Array.isArray((err as { issues: unknown }).issues)
  ) {
    return null;
  }

  const issues = (err as { issues: ZodIssueLike[] }).issues;
  const parts: string[] = [];
  const seen = new Set<string>();

  for (const issue of issues) {
    const code = typeof issue.code === "string" ? issue.code : "invalid";
    let safePath = "root";
    if (Array.isArray(issue.path) && issue.path.length > 0) {
      const segments = issue.path.map((seg) =>
        typeof seg === "number" ? "[]" : typeof seg === "string" ? seg : "?",
      );
      const rowsIdx = segments.indexOf("rows");
      safePath =
        rowsIdx !== -1
          ? segments.slice(0, rowsIdx + 1).join(".")
          : segments.join(".");
    }
    const entry = `${safePath} (${code})`;
    if (!seen.has(entry)) {
      seen.add(entry);
      parts.push(entry);
      if (parts.length >= 5) {
        break;
      }
    }
  }

  return parts.length > 0
    ? `Invalid study payload: ${parts.join(", ")}`
    : "Invalid study payload";
}

async function readStudyInputFile(filePath: string): Promise<string> {
  const resolved = path.resolve(filePath);

  let preStat: Stats;
  try {
    preStat = await fs.stat(resolved);
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "ENOENT") {
      throw new CliError("Study file not found");
    }
    if (code === "EACCES") {
      throw new CliError("Permission denied reading study file");
    }
    throw new CliError("Unable to inspect study file");
  }

  if (!preStat.isFile()) {
    throw new CliError("Study input path must be a regular file");
  }
  if (preStat.size > MAX_STUDY_BYTES) {
    throw new CliError("Study file exceeds 8 MiB limit");
  }
  if (preStat.size === 0) {
    throw new CliError("Study file is empty");
  }

  let fh: FileHandle;
  try {
    fh = await fs.open(resolved, "r");
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "ENOENT") {
      throw new CliError("Study file not found");
    }
    if (code === "EACCES") {
      throw new CliError("Permission denied reading study file");
    }
    throw new CliError("Unable to open study file");
  }

  try {
    const fdStat = await fh.stat();
    if (!fdStat.isFile()) {
      throw new CliError("Study input path must be a regular file");
    }
    if (fdStat.size > MAX_STUDY_BYTES) {
      throw new CliError("Study file exceeds 8 MiB limit");
    }
    if (fdStat.size === 0) {
      throw new CliError("Study file is empty");
    }

    const chunks: Buffer[] = [];
    let total = 0;
    const buf = Buffer.allocUnsafe(64 * 1024);

    while (true) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      if (total > MAX_STUDY_BYTES) {
        throw new CliError("Study file exceeds 8 MiB limit");
      }
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }

    return Buffer.concat(chunks, total).toString("utf8");
  } finally {
    await fh.close().catch(() => {});
  }
}

async function main(): Promise<void> {
  let fileArg: string;
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        file: { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    });
    if (typeof values.file !== "string" || values.file.trim().length === 0) {
      throw new CliError("Usage: node scripts/import-study.ts --file <path>");
    }
    fileArg = values.file;
  } catch (err) {
    if (err instanceof CliError) {
      throw err;
    }
    throw new CliError("Usage: node scripts/import-study.ts --file <path>");
  }

  const text = await readStudyInputFile(fileArg);

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CliError("Input file is not valid JSON");
  }

  let digest: string;
  try {
    digest = await importStudy(raw);
  } catch (err) {
    if (err instanceof StudyStoreError) {
      throw new CliError(err.message);
    }
    const zodSummary = formatSafeZodError(err);
    if (zodSummary !== null) {
      throw new CliError(zodSummary);
    }
    throw new CliError("Study validation failed");
  }

  const study = await loadStudy(digest);
  const summary = summarize(study);

  const output = {
    studyKey: digest,
    digest,
    path: `.playtestforge-data/studies/${digest}.json`,
    gameId: study.profile.gameId,
    rulesVersion: study.profile.rulesVersion,
    dataId: study.data.id,
    metricId: study.data.metricId,
    summary: {
      state: summary.state,
      mean: summary.mean,
      sampleCount: summary.sampleCount,
      missing: summary.missing,
      totalRows: summary.totalRows,
      group: summary.group,
      unit: summary.unit,
      target: summary.target,
      source: summary.source,
    },
  };

  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}

main().catch((err: unknown) => {
  const message =
    err instanceof CliError || err instanceof StudyStoreError
      ? err.message
      : "Failed to import study";
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
