import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { exportValidationCsv } from "../../game/export-csv.ts";
import { exportPrintAndPlayPdf } from "../../game/export-pdf.ts";
import {
  DEFAULT_VALIDATION_GATE,
  type ExportArtifacts,
  type GameCatalog,
  type PairedValidationReport,
  type ValidationGatePolicy,
} from "../../shared/contracts.ts";

export class ExportGateBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportGateBlockedError";
  }
}

export type GatePolicyStatus = "current" | "historical" | "missing";

const REQUIRED_POLICY_KEYS = [
  "minArchetypeWinRate",
  "maxArchetypeWinRate",
  "minMatchupWinRate",
  "maxMatchupWinRate",
  "maxStalemateRate",
  "maxStalemateIncrease",
] as const;

export function classifyValidationGatePolicy(
  policy: Partial<ValidationGatePolicy> | null | undefined,
): GatePolicyStatus {
  if (!policy || typeof policy !== "object") {
    return "missing";
  }
  for (const key of REQUIRED_POLICY_KEYS) {
    const value = policy[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return "missing";
    }
  }
  return REQUIRED_POLICY_KEYS.every((key) => policy[key] === DEFAULT_VALIDATION_GATE[key])
    ? "current"
    : "historical";
}

function formatGatePolicyBand(policy: ValidationGatePolicy): string {
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  return `guild ${pct(policy.minArchetypeWinRate)}–${pct(policy.maxArchetypeWinRate)}, matchup ${pct(policy.minMatchupWinRate)}–${pct(policy.maxMatchupWinRate)}, stalemate <= ${pct(policy.maxStalemateRate)} (+${pct(policy.maxStalemateIncrease)})`;
}

function assertCurrentExportGate(
  report: PairedValidationReport,
  kind: "PDF" | "CSV" | "Export",
): void {
  const prefix = kind === "Export" ? "Export blocked" : `${kind} export blocked`;
  if (!report?.gate) {
    throw new ExportGateBlockedError(`${prefix}: validation gate result is missing.`);
  }
  if (!report.gate.passed || !report.gate.exportAllowed) {
    throw new ExportGateBlockedError(
      `${prefix}: validation gate did not pass (${report.gate.summary}).`,
    );
  }
  const policyStatus = classifyValidationGatePolicy(report.gate.policy);
  if (policyStatus === "missing") {
    throw new ExportGateBlockedError(
      `${prefix}: validation gate threshold policy is missing or incomplete; refusing to generate new validated artifacts without the current gate policy.`,
    );
  }
  if (policyStatus === "historical") {
    throw new ExportGateBlockedError(
      `${prefix}: validation report used a historical gate threshold policy (${formatGatePolicyBand(report.gate.policy)}) instead of the current policy (${formatGatePolicyBand(DEFAULT_VALIDATION_GATE)}). Re-validate under the current policy before generating new artifacts.`,
    );
  }
  if (
    !Array.isArray(report.gate.checks) ||
    report.gate.checks.length === 0 ||
    report.gate.checks.some((check) => !check.passed)
  ) {
    throw new ExportGateBlockedError(
      `${prefix}: validation gate checks did not all pass (${report.gate.summary}).`,
    );
  }
}

export function getArtifactsDir(): string {
  if (process.env.VERCEL) {
    return path.join(/*turbopackIgnore: true*/ os.tmpdir(), "playtestforge-artifacts");
  }
  return path.join(/*turbopackIgnore: true*/ process.cwd(), ".playtestforge-artifacts");
}

function sanitizeFileSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "patch"
  );
}

export async function generatePrintAndPlayPdf(
  report: PairedValidationReport,
  catalog: GameCatalog,
): Promise<Uint8Array> {
  assertCurrentExportGate(report, "PDF");
  return exportPrintAndPlayPdf({
    validationReport: report,
    catalog,
    allowUnvalidatedPreview: false,
  });
}

export function generateValidationCsv(report: PairedValidationReport): string {
  assertCurrentExportGate(report, "CSV");
  return exportValidationCsv(report);
}

export async function exportValidatedArtifacts(
  report: PairedValidationReport,
  catalog: GameCatalog,
): Promise<ExportArtifacts> {
  assertCurrentExportGate(report, "Export");

  const pdfBytes = await generatePrintAndPlayPdf(report, catalog);
  const csvText = generateValidationCsv(report);

  const slug = sanitizeFileSlug(report.patch.patchId || report.patch.title);
  const shortHash = crypto.randomBytes(4).toString("hex");
  const artifactId = `${slug}-${shortHash}`;
  const pdfFilename = `harbor-guild-${artifactId}.pdf`;
  const csvFilename = `harbor-guild-${artifactId}.csv`;

  const dir = getArtifactsDir();
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(/*turbopackIgnore: true*/ dir, `${artifactId}.pdf`), pdfBytes),
    fs.writeFile(path.join(/*turbopackIgnore: true*/ dir, `${artifactId}.csv`), csvText, "utf8"),
    fs.writeFile(
      path.join(/*turbopackIgnore: true*/ dir, `${artifactId}.meta.json`),
      JSON.stringify({
        artifactId,
        patchId: report.patch.patchId,
        validationId: report.validationId,
        pdfFilename,
        csvFilename,
        generatedAt: new Date().toISOString(),
        gatePassed: true,
        gatePolicy: report.gate.policy,
      }),
      "utf8",
    ),
  ]);

  // Note: Local-only default. Optional private Vercel Blob upload requires BOTH token AND explicit opt-in flag.
  let storage: "vercel_blob" | "local_file" = "local_file";
  if (process.env.BLOB_READ_WRITE_TOKEN && process.env.PLAYTESTFORGE_ENABLE_BLOB === "1") {
    try {
      const { put } = await import("@vercel/blob");
      await Promise.all([
        put(`playtestforge/${pdfFilename}`, Buffer.from(pdfBytes), {
          access: "private" as unknown as "public",
          contentType: "application/pdf",
          addRandomSuffix: false,
        }),
        put(`playtestforge/${csvFilename}`, csvText, {
          access: "private" as unknown as "public",
          contentType: "text/csv; charset=utf-8",
          addRandomSuffix: false,
        }),
      ]);
      storage = "vercel_blob";
    } catch {
      storage = "local_file";
    }
  }

  return {
    artifactId,
    pdfUrl: `/api/lab/artifacts/${artifactId}?format=pdf`,
    pdfFilename,
    csvUrl: `/api/lab/artifacts/${artifactId}?format=csv`,
    csvFilename,
    storage,
    generatedAt: new Date().toISOString(),
    patchId: report.patch.patchId,
  };
}

export async function readLocalArtifact(
  artifactId: string,
  format: "pdf" | "csv",
): Promise<{ bytes: Uint8Array; filename: string; contentType: string } | null> {
  if (!/^[a-z0-9-]+$/i.test(artifactId)) return null;
  const dir = getArtifactsDir();
  const filePath = path.join(/*turbopackIgnore: true*/ dir, `${artifactId}.${format}`);
  const metaPath = path.join(/*turbopackIgnore: true*/ dir, `${artifactId}.meta.json`);
  try {
    const [bytes, metaRaw] = await Promise.all([
      fs.readFile(filePath),
      fs.readFile(metaPath, "utf8").catch(() => "{}"),
    ]);
    const meta = JSON.parse(metaRaw) as { pdfFilename?: string; csvFilename?: string };
    const filename =
      format === "pdf"
        ? meta.pdfFilename || `harbor-guild-${artifactId}.pdf`
        : meta.csvFilename || `harbor-guild-${artifactId}.csv`;
    return {
      bytes,
      filename,
      contentType: format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8",
    };
  } catch {
    return null;
  }
}
