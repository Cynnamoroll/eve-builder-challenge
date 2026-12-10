import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ExportGateBlockedError,
  classifyValidationGatePolicy,
  exportValidatedArtifacts,
  generatePrintAndPlayPdf,
  generateValidationCsv,
  readLocalArtifact,
} from "../agent/lib/exporters.ts";
import { DownloadSheetPanel } from "../app/components/DownloadSheetPanel.tsx";
import { ValidationResultPanel } from "../app/components/ValidationResultPanel.tsx";
import { loadBaseCatalog } from "../game/catalog.ts";
import { runPairedValidation } from "../game/simulate.ts";
import {
  DEFAULT_VALIDATION_GATE,
  type BalancePatch,
  type PairedValidationReport,
  type RecordedReplayBundle,
} from "../shared/contracts.ts";

async function snapshotDirHashes(dirPath: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(dirPath)).sort();
  } catch {
    return result;
  }
  for (const name of entries) {
    const full = path.join(dirPath, name);
    const stat = await fs.stat(full);
    if (!stat.isFile()) continue;
    const bytes = await fs.readFile(full);
    result[name] = crypto.createHash("sha256").update(bytes).digest("hex");
  }
  return result;
}

async function sha256File(filePath: string): Promise<string | null> {
  try {
    const bytes = await fs.readFile(filePath);
    return crypto.createHash("sha256").update(bytes).digest("hex");
  } catch {
    return null;
  }
}

async function main() {
  const root = process.cwd();
  const sampleExportsDir = path.join(root, "shared", "sample-exports");
  const localArtifactsDir = path.join(root, ".playtestforge-artifacts");
  const recordedReplayPath = path.join(root, "shared", "recorded-replay.json");
  const labStatePath = path.join(root, ".playtestforge-data", "lab-state.json");

  // 1. Capture baseline hashes of all archived files so we can prove zero bytes change.
  const beforeSampleHashes = await snapshotDirHashes(sampleExportsDir);
  const beforeArtifactHashes = await snapshotDirHashes(localArtifactsDir);
  const beforeReplayHash = await sha256File(recordedReplayPath);
  const beforeLabStateHash = await sha256File(labStatePath);

  assert.ok(Object.keys(beforeSampleHashes).length >= 2, "Expected archived sample exports to exist");
  assert.ok(beforeReplayHash, "Expected shared/recorded-replay.json to exist");

  const replay = JSON.parse(await fs.readFile(recordedReplayPath, "utf8")) as RecordedReplayBundle;
  const catalog = loadBaseCatalog();
  const legacyPassed = replay.approvedValidation;
  const legacyFailed = replay.failedGateDemo;
  assert.ok(legacyFailed, "Expected failedGateDemo in recorded-replay.json");

  // 2. Verify legacy passed report is classified as historical and CANNOT generate new PDF/CSV/artifacts.
  assert.equal(legacyPassed.gate.passed, true);
  assert.equal(legacyPassed.gate.exportAllowed, true);
  assert.equal(classifyValidationGatePolicy(legacyPassed.gate.policy), "historical");

  await assert.rejects(
    () => generatePrintAndPlayPdf(legacyPassed, catalog),
    (err: unknown) =>
      err instanceof ExportGateBlockedError && /historical gate threshold policy/i.test(err.message),
  );
  assert.throws(
    () => generateValidationCsv(legacyPassed),
    (err: unknown) =>
      err instanceof ExportGateBlockedError && /historical gate threshold policy/i.test(err.message),
  );
  await assert.rejects(
    () => exportValidatedArtifacts(legacyPassed, catalog),
    (err: unknown) =>
      err instanceof ExportGateBlockedError && /historical gate threshold policy/i.test(err.message),
  );

  // Legacy failed report also remains blocked.
  await assert.rejects(() => generatePrintAndPlayPdf(legacyFailed, catalog), ExportGateBlockedError);
  assert.throws(() => generateValidationCsv(legacyFailed), ExportGateBlockedError);
  await assert.rejects(() => exportValidatedArtifacts(legacyFailed, catalog), ExportGateBlockedError);

  // 3. Verify missing / incomplete / non-finite / partially mismatched threshold policies fail closed.
  const missingPolicyReport = structuredClone(legacyPassed) as PairedValidationReport;
  // @ts-expect-error Intentional missing policy test
  delete missingPolicyReport.gate.policy;
  assert.equal(classifyValidationGatePolicy(missingPolicyReport.gate.policy), "missing");

  await assert.rejects(
    () => generatePrintAndPlayPdf(missingPolicyReport, catalog),
    (err: unknown) => err instanceof ExportGateBlockedError && /missing or incomplete/i.test(err.message),
  );
  assert.throws(
    () => generateValidationCsv(missingPolicyReport),
    (err: unknown) => err instanceof ExportGateBlockedError && /missing or incomplete/i.test(err.message),
  );
  await assert.rejects(
    () => exportValidatedArtifacts(missingPolicyReport, catalog),
    (err: unknown) => err instanceof ExportGateBlockedError && /missing or incomplete/i.test(err.message),
  );

  const partialPolicyReport = structuredClone(legacyPassed) as PairedValidationReport;
  partialPolicyReport.gate.policy = {
    ...DEFAULT_VALIDATION_GATE,
    // @ts-expect-error Intentional incomplete policy test
    maxStalemateRate: undefined,
  };
  assert.equal(classifyValidationGatePolicy(partialPolicyReport.gate.policy), "missing");
  await assert.rejects(() => generatePrintAndPlayPdf(partialPolicyReport, catalog), ExportGateBlockedError);
  assert.throws(() => generateValidationCsv(partialPolicyReport), ExportGateBlockedError);

  const staleMismatchReport = structuredClone(legacyPassed) as PairedValidationReport;
  staleMismatchReport.gate.policy = {
    ...DEFAULT_VALIDATION_GATE,
    maxStalemateRate: 0.3,
  };
  assert.equal(classifyValidationGatePolicy(staleMismatchReport.gate.policy), "historical");
  await assert.rejects(() => generatePrintAndPlayPdf(staleMismatchReport, catalog), ExportGateBlockedError);
  assert.throws(() => generateValidationCsv(staleMismatchReport), ExportGateBlockedError);

  // 4. Verify read-only archived downloads remain readable without modifying bytes.
  const archivedPdfFile = Object.keys(beforeArtifactHashes).find((name) => name.endsWith(".pdf"));
  if (archivedPdfFile) {
    const archivedId = archivedPdfFile.replace(/\.pdf$/, "");
    const readPdf = await readLocalArtifact(archivedId, "pdf");
    const readCsv = await readLocalArtifact(archivedId, "csv");
    assert.ok(readPdf && readPdf.bytes.byteLength > 0, "Expected archived PDF to stay readable");
    assert.ok(readCsv && readCsv.bytes.byteLength > 0, "Expected archived CSV to stay readable");
    assert.equal(
      crypto.createHash("sha256").update(readPdf.bytes).digest("hex"),
      beforeArtifactHashes[archivedPdfFile],
    );
  }

  // 5. Verify a legitimate current report (45-55% policy) IS permitted without issuing a release in the repo.
  const currentPatch: BalancePatch = {
    patchId: "test-current-policy-cap-1",
    title: "Cap Tide Ledger triggersPerTurn (3 -> 1)",
    rationale: "Legitimate current-policy validation check without issuing a release.",
    edits: [{ cardId: "tide_ledger", field: "triggersPerTurn", from: 3, to: 1 }],
  };
  const currentPassed = runPairedValidation({
    splitKind: "retune_validation",
    startSeed: 20001,
    pairCount: 200,
    patch: currentPatch,
    bootstrapResamples: 50,
  });
  assert.equal(currentPassed.gate.passed, true, currentPassed.gate.summary);
  assert.equal(currentPassed.gate.exportAllowed, true);
  assert.equal(classifyValidationGatePolicy(currentPassed.gate.policy), "current");

  const pdfBytes = await generatePrintAndPlayPdf(currentPassed, catalog);
  assert.ok(pdfBytes.byteLength > 3000, "Expected valid PDF bytes for legitimate current report");
  assert.equal(new TextDecoder().decode(pdfBytes.slice(0, 5)), "%PDF-");

  const csvText = generateValidationCsv(currentPassed);
  assert.match(csvText, /^section,subject,metric,baseline_value,patched_value/m);
  assert.match(csvText, /test-current-policy-cap-1/);

  // Also test exportValidatedArtifacts inside a disposable temp directory so no release is written to the repo.
  const scratchRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ptf-export-policy-test-"));
  const originalCwd = process.cwd();
  try {
    process.chdir(scratchRoot);
    const ephemeralArtifacts = await exportValidatedArtifacts(currentPassed, catalog);
    assert.equal(ephemeralArtifacts.storage, "local_file");
    const scratchPdf = await readLocalArtifact(ephemeralArtifacts.artifactId, "pdf");
    const scratchCsv = await readLocalArtifact(ephemeralArtifacts.artifactId, "csv");
    assert.ok(scratchPdf && scratchPdf.bytes.byteLength > 3000);
    assert.ok(scratchCsv && scratchCsv.bytes.byteLength > 100);
  } finally {
    process.chdir(originalCwd);
    await fs.rm(scratchRoot, { recursive: true, force: true });
  }

  // 6. Verify UI components retain read-only archived downloads, never label them verified current,
  //    and keep historical policy status distinct from passed/failed outcomes.
  const archivedDownloadHtml = renderToStaticMarkup(
    React.createElement(DownloadSheetPanel, { catalog, validation: legacyPassed }),
  );
  assert.match(archivedDownloadHtml, /data-export-state="archived_readonly"/);
  assert.match(archivedDownloadHtml, /data-policy-status="historical"/);
  assert.match(archivedDownloadHtml, /data-gate-outcome="passed"/);
  assert.match(archivedDownloadHtml, /Archived Read-Only/i);
  assert.match(archivedDownloadHtml, /Not Verified Current|Never Verified Current/i);
  assert.match(archivedDownloadHtml, /href="\/api\/lab\/artifacts\/sample-tide-ledger-draw-0\?format=pdf"/);
  assert.match(archivedDownloadHtml, /href="\/api\/lab\/artifacts\/sample-tide-ledger-draw-0\?format=csv"/);
  assert.doesNotMatch(archivedDownloadHtml, /Export Verified/i);
  assert.doesNotMatch(archivedDownloadHtml, /Verified Print-and-Play Ready/i);
  assert.doesNotMatch(archivedDownloadHtml, /ptf-badge-pass/);
  assert.doesNotMatch(archivedDownloadHtml, /ptf-btn-approve/);

  const legacyFailedDownloadHtml = renderToStaticMarkup(
    React.createElement(DownloadSheetPanel, { catalog, validation: legacyFailed }),
  );
  assert.match(legacyFailedDownloadHtml, /data-export-state="blocked"/);
  assert.match(legacyFailedDownloadHtml, /data-policy-status="historical"/);
  assert.match(legacyFailedDownloadHtml, /data-gate-outcome="failed"/);
  assert.match(legacyFailedDownloadHtml, /Recorded Outcome: Failed/i);
  assert.match(legacyFailedDownloadHtml, /Archived Policy/i);
  assert.doesNotMatch(legacyFailedDownloadHtml, /href="\/api\/lab\/artifacts\//);

  const missingPolicyDownloadHtml = renderToStaticMarkup(
    React.createElement(DownloadSheetPanel, { catalog, validation: missingPolicyReport }),
  );
  assert.match(missingPolicyDownloadHtml, /data-policy-status="missing"/);
  assert.match(missingPolicyDownloadHtml, /Not Verified Current|Never Verified Current/i);
  assert.doesNotMatch(missingPolicyDownloadHtml, /Export Verified/i);

  const currentWithEphemeralMeta: PairedValidationReport = {
    ...currentPassed,
    artifacts: {
      artifactId: "ephemeral-preview-only",
      pdfUrl: "/api/lab/artifacts/ephemeral-preview-only?format=pdf",
      pdfFilename: "harbor-guild-ephemeral-preview-only.pdf",
      csvUrl: "/api/lab/artifacts/ephemeral-preview-only?format=csv",
      csvFilename: "harbor-guild-ephemeral-preview-only.csv",
      storage: "local_file",
      generatedAt: currentPassed.createdAt,
      patchId: currentPassed.patch.patchId,
    },
  };
  const currentDownloadHtml = renderToStaticMarkup(
    React.createElement(DownloadSheetPanel, { catalog, validation: currentWithEphemeralMeta }),
  );
  assert.match(currentDownloadHtml, /data-export-state="verified_current"/);
  assert.match(currentDownloadHtml, /data-policy-status="current"/);
  assert.match(currentDownloadHtml, /Export Verified \(Current\)/);

  const legacyPassedValidationHtml = renderToStaticMarkup(
    React.createElement(ValidationResultPanel, { catalog, validation: legacyPassed }),
  );
  assert.match(legacyPassedValidationHtml, /data-policy-status="historical"/);
  assert.match(legacyPassedValidationHtml, /data-outcome="passed"/);
  assert.doesNotMatch(legacyPassedValidationHtml, /data-passed="true"/);
  assert.doesNotMatch(legacyPassedValidationHtml, /ptf-badge-pass/);
  assert.match(legacyPassedValidationHtml, /HISTORICAL THRESHOLD POLICY · NEVER VERIFIED CURRENT/);
  assert.match(legacyPassedValidationHtml, /RECORDED OUTCOME: PASSED \(ARCHIVED POLICY\)/);

  const legacyFailedValidationHtml = renderToStaticMarkup(
    React.createElement(ValidationResultPanel, { catalog, validation: legacyFailed }),
  );
  assert.match(legacyFailedValidationHtml, /data-policy-status="historical"/);
  assert.match(legacyFailedValidationHtml, /data-outcome="failed"/);
  assert.match(legacyFailedValidationHtml, /data-passed="false"/);
  assert.match(legacyFailedValidationHtml, /HISTORICAL THRESHOLD POLICY · NEVER VERIFIED CURRENT/);
  assert.match(legacyFailedValidationHtml, /RECORDED OUTCOME: FAILED \(ARCHIVED POLICY\)/);

  const missingPolicyValidationHtml = renderToStaticMarkup(
    React.createElement(ValidationResultPanel, { catalog, validation: missingPolicyReport }),
  );
  assert.match(missingPolicyValidationHtml, /data-policy-status="missing"/);
  assert.match(missingPolicyValidationHtml, /MISSING THRESHOLD POLICY · NEVER VERIFIED CURRENT/);
  assert.match(missingPolicyValidationHtml, /Policy Missing/);

  const currentValidationHtml = renderToStaticMarkup(
    React.createElement(ValidationResultPanel, { catalog, validation: currentPassed }),
  );
  assert.match(currentValidationHtml, /data-policy-status="current"/);
  assert.match(currentValidationHtml, /data-outcome="passed"/);
  assert.match(currentValidationHtml, /data-passed="true"/);
  assert.match(currentValidationHtml, /VALIDATION PASSED ✓ — PRINT-AND-PLAY EXPORT UNLOCKED/);

  // 7. Verify zero archived bytes were modified and no release files were created in the repo.
  assert.deepEqual(await snapshotDirHashes(sampleExportsDir), beforeSampleHashes);
  assert.deepEqual(await snapshotDirHashes(localArtifactsDir), beforeArtifactHashes);
  assert.equal(await sha256File(recordedReplayPath), beforeReplayHash);
  assert.equal(await sha256File(labStatePath), beforeLabStateHash);

  console.log(
    JSON.stringify(
      {
        ok: true,
        checks: [
          "legacy_passed_blocked_pdf_csv_artifacts",
          "legacy_failed_blocked",
          "missing_and_incomplete_policy_fail_closed",
          "archived_readonly_downloads_retained_and_never_labeled_current",
          "historical_policy_status_distinct_from_outcome",
          "current_policy_report_permitted_without_issuing_release",
          "archived_bytes_unmodified",
        ],
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
