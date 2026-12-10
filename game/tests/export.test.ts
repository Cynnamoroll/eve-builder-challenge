import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { BalancePatch } from "../../shared/contracts.ts";
import { exportValidationCsv } from "../export-csv.ts";
import { exportPrintAndPlayPdf } from "../export-pdf.ts";
import { runPairedValidation } from "../simulate.ts";

test("CSV and PDF exporters work for passing validation and PDF blocks failed validation", async () => {
  const goodPatch: BalancePatch = {
    patchId: "patch-tl-cap-1",
    title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
    rationale: "Single-number balance fix.",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
  };
  const passing = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 100,
    patch: goodPatch,
    bootstrapResamples: 200,
  });
  assert.equal(passing.gate.passed, true);

  const csv = exportValidationCsv(passing);
  assert.match(csv, /^section,subject,metric,baseline_value,patched_value/m);
  assert.match(csv, /archetype_summary,smuggler,win_rate/);
  assert.match(csv, /matchup_delta,smuggler_vs_merchant/);
  assert.match(csv, /heuristic bots/i);

  const pdfBytes = await exportPrintAndPlayPdf({ validationReport: passing });
  assert.ok(pdfBytes.byteLength > 3000, "PDF should be non-trivial");
  const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
  assert.equal(header, "%PDF-");

  // Failed validation must refuse PDF export by default.
  const badPatch: BalancePatch = {
    patchId: "patch-weak",
    title: "Fog Signal cost 3 -> 4",
    rationale: "Does not fix Tide Ledger.",
    edits: [{ cardId: "fog_signal", field: "cost", from: 3, to: 4 }],
  };
  const failing = runPairedValidation({
    splitKind: "validation",
    startSeed: 10001,
    pairCount: 100,
    patch: badPatch,
    bootstrapResamples: 200,
  });
  assert.equal(failing.gate.passed, false);
  await assert.rejects(
    () => exportPrintAndPlayPdf({ validationReport: failing }),
    /Refusing to export print-and-play PDF/i
  );
});

test("game/cli.ts subcommands catalog, simulate, validate, replay produce valid JSON contracts", () => {
  const cwd = process.cwd();
  const catOut = JSON.parse(execFileSync("node", ["game/cli.ts", "catalog"], { cwd, encoding: "utf8" }));
  assert.equal(catOut.gameId, "harbor-guild");
  assert.equal(catOut.cards.length, 18);

  const simOut = JSON.parse(
    execFileSync(
      "node",
      ["game/cli.ts", "simulate", "--split", "exploration", "--start-seed", "1", "--pairs", "30"],
      { cwd, encoding: "utf8" }
    )
  );
  assert.equal(simOut.matchups.length, 3);
  assert.ok(simOut.featuredReplays.length >= 1);

  const dir = mkdtempSync(join(tmpdir(), "ptf-cli-"));
  const patchFile = join(dir, "patch.json");
  writeFileSync(
    patchFile,
    JSON.stringify({
      patchId: "cli-test",
      title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
      rationale: "CLI test",
      edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
    })
  );

  const valOut = JSON.parse(
    execFileSync(
      "node",
      [
        "game/cli.ts",
        "validate",
        "--split",
        "validation",
        "--start-seed",
        "10001",
        "--pairs",
        "100",
        "--patch-file",
        patchFile,
      ],
      { cwd, encoding: "utf8" }
    )
  );
  assert.equal(valOut.artifacts, null);
  assert.equal(valOut.gate.passed, true);

  const repOut = JSON.parse(
    execFileSync(
      "node",
      ["game/cli.ts", "replay", "--seed", "1", "--deck-a", "smuggler", "--deck-b", "merchant", "--swap", "0"],
      { cwd, encoding: "utf8" }
    )
  );
  assert.equal(repOut.seed, 1);
  assert.ok(Array.isArray(repOut.turns) && repOut.turns.length > 0);
});
