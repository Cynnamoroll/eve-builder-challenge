import crypto from "node:crypto";
import { authenticateRequest } from "@/agent/lib/auth";
import { exportValidatedArtifacts } from "@/agent/lib/exporters";
import { readLabStore, recordRevision } from "@/agent/lib/lab-store";
import { evaluatePatchPolicy } from "@/agent/lib/patch-policy";
import {
  GameSimulatorUnavailableError,
  loadGameCatalog,
  runPairedValidationSimulation,
} from "@/agent/lib/simulator-runner";
import { DEFAULT_SPLITS, type BalancePatch, type PairedValidationReport } from "@/shared/contracts";

export async function POST(request: Request) {
  const principal = authenticateRequest(request);
  if (!principal) {
    return Response.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let body: {
    patch?: BalancePatch;
    splitKind?: "validation" | "retune_validation";
    startSeed?: number;
    pairCount?: number;
    allowReuseSplit?: boolean;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  if (!body.patch) {
    return Response.json(
      { ok: false, error: "Missing patch payload." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const [catalog, store] = await Promise.all([loadGameCatalog(), readLabStore()]);
    const policy = evaluatePatchPolicy(body.patch, catalog);
    if (!policy.allowed) {
      await recordRevision({
        revisionId: body.patch.patchId || `denied-${crypto.randomBytes(3).toString("hex")}`,
        createdAt: new Date().toISOString(),
        patch: body.patch,
        status: "policy_denied",
        denialReason: policy.reason,
      });
      return Response.json(
        { ok: false, error: policy.reason, evaluation: policy },
        { status: 422, headers: { "cache-control": "no-store" } },
      );
    }

    const splitKind = body.splitKind ?? "validation";
    const startSeed =
      typeof body.startSeed === "number" && Number.isInteger(body.startSeed) && body.startSeed >= 1000
        ? body.startSeed
        : splitKind === "retune_validation"
          ? DEFAULT_SPLITS.retune.startSeed
          : DEFAULT_SPLITS.validation.startSeed;
    const pairCount =
      typeof body.pairCount === "number" &&
      Number.isInteger(body.pairCount) &&
      body.pairCount >= 10 &&
      body.pairCount <= 500
        ? body.pairCount
        : DEFAULT_SPLITS.validation.pairCount;

    const alreadyUsed = store.usedValidationSeeds.includes(startSeed);
    const rawReport = await runPairedValidationSimulation({
      patch: body.patch,
      split: splitKind,
      startSeed,
      pairCount,
      reusedSplit: alreadyUsed,
    });

    const report: PairedValidationReport = alreadyUsed
      ? {
          ...rawReport,
          split: {
            ...rawReport.split,
            reusedValidationSplit: true,
            reusedWarning:
              rawReport.split.reusedWarning ||
              `Reused validation split (startSeed=${startSeed}, not fresh). Use seeds 20001-20200 for an independent retune.`,
          },
        }
      : rawReport;

    let completed: PairedValidationReport = { ...report, artifacts: null };
    if (report.gate.passed && report.gate.exportAllowed) {
      const artifacts = await exportValidatedArtifacts(report, catalog);
      completed = { ...report, artifacts };
    }

    await recordRevision(
      {
        revisionId: `rev-${completed.validationId || crypto.randomBytes(3).toString("hex")}`,
        createdAt: completed.createdAt || new Date().toISOString(),
        patch: completed.patch,
        status: completed.gate.passed ? "validated_passed" : "validated_failed",
        validationReport: completed,
      },
      startSeed,
    );

    return Response.json(completed, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const status = err instanceof GameSimulatorUnavailableError ? 503 : 500;
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status, headers: { "cache-control": "no-store" } },
    );
  }
}
