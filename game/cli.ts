import { readFileSync, writeFileSync } from "node:fs";
import { loadBaseCatalog } from "./catalog.ts";
import { runMatch } from "./engine.ts";
import { exportValidationCsv } from "./export-csv.ts";
import { exportPrintAndPlayPdf } from "./export-pdf.ts";
import { applyBalancePatch, evaluatePatchPolicy } from "./patch.ts";
import { botPolicyForSeed, runPairedValidation, runSimulationSummary } from "./simulate.ts";
import type { ArchetypeId, BalancePatch, SplitKind } from "../shared/contracts.ts";

function parseArgs(argv: readonly string[]): {
  readonly command: string;
  readonly flags: Map<string, string | boolean>;
} {
  const [command = "", ...rest] = argv;
  const flags = new Map<string, string | boolean>();
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]!;
    if (!token.startsWith("--")) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx > 0) {
      flags.set(token.slice(2, eqIdx), token.slice(eqIdx + 1));
      continue;
    }
    const key = token.slice(2);
    const next = rest[i + 1];
    if (next && !next.startsWith("--")) {
      flags.set(key, next);
      i += 1;
    } else {
      flags.set(key, true);
    }
  }
  return { command, flags };
}

function readPatchFile(path: string): BalancePatch {
  return JSON.parse(readFileSync(path, "utf8")) as BalancePatch;
}

function intFlag(flags: Map<string, string | boolean>, key: string, fallback: number): number {
  const raw = flags.get(key);
  if (raw === undefined || typeof raw === "boolean") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid integer for --${key}: ${raw}`);
  }
  return parsed;
}

function strFlag(flags: Map<string, string | boolean>, key: string): string | undefined {
  const raw = flags.get(key);
  return typeof raw === "string" ? raw : undefined;
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const catalog = loadBaseCatalog();

  if (command === "catalog") {
    process.stdout.write(JSON.stringify(catalog, null, 2) + "\n");
    return;
  }

  if (command === "check-patch") {
    const patchPath = strFlag(flags, "patch-file");
    if (!patchPath) throw new Error("--patch-file is required for check-patch");
    const patch = readPatchFile(patchPath);
    const evaluation = evaluatePatchPolicy(patch, catalog);
    process.stdout.write(JSON.stringify(evaluation, null, 2) + "\n");
    return;
  }

  if (command === "simulate") {
    const splitKind = (strFlag(flags, "split") ?? "exploration") as SplitKind;
    const startSeed = intFlag(flags, "start-seed", 1);
    const pairCount = intFlag(flags, "pairs", 200);
    const reused = flags.get("reused-split") === true;
    const patchPath = strFlag(flags, "patch-file");
    const patch = patchPath ? readPatchFile(patchPath) : null;

    const summary = runSimulationSummary({
      splitKind,
      startSeed,
      pairCount,
      reusedValidationSplit: reused,
      patch,
      catalog,
    });
    process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    return;
  }

  if (command === "validate") {
    const splitKind = (strFlag(flags, "split") ?? "validation") as
      | "validation"
      | "retune_validation";
    const startSeed = intFlag(flags, "start-seed", 10001);
    const pairCount = intFlag(flags, "pairs", 200);
    const reused = flags.get("reused-split") === true;
    const patchPath = strFlag(flags, "patch-file");
    if (!patchPath) throw new Error("--patch-file is required for validate");
    const patch = readPatchFile(patchPath);

    const report = runPairedValidation({
      splitKind,
      startSeed,
      pairCount,
      reusedValidationSplit: reused,
      patch,
      catalog,
    });

    const pdfOut = strFlag(flags, "pdf-out");
    const csvOut = strFlag(flags, "csv-out");
    if (csvOut) {
      writeFileSync(csvOut, exportValidationCsv(report), "utf8");
    }
    if (pdfOut) {
      const pdfBytes = await exportPrintAndPlayPdf({ validationReport: report, catalog });
      writeFileSync(pdfOut, pdfBytes);
    }

    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    return;
  }

  if (command === "replay") {
    const seed = intFlag(flags, "seed", 1);
    const deckA = (strFlag(flags, "deck-a") ?? "smuggler") as ArchetypeId;
    const deckB = (strFlag(flags, "deck-b") ?? "merchant") as ArchetypeId;
    const swap = intFlag(flags, "swap", 0) === 1 ? 1 : 0;
    const patchPath = strFlag(flags, "patch-file");
    const patch = patchPath ? readPatchFile(patchPath) : null;
    const cardsOverride = patch ? applyBalancePatch(patch, catalog).cards : catalog.cards;

    const result = runMatch({
      seed,
      deckA,
      deckB,
      sideSwapIndex: swap,
      botPolicy: botPolicyForSeed(seed),
      rulesVersion: patch ? "patched" : "baseline",
      catalog,
      cardsOverride,
      recordReplay: true,
    });

    process.stdout.write(JSON.stringify(result.replay, null, 2) + "\n");
    return;
  }

  throw new Error(
    `Unknown command "${command}". Expected one of: catalog, simulate, validate, replay, check-patch`
  );
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`game/cli.ts error: ${msg}\n`);
  process.exit(1);
});
