import crypto from "node:crypto";
import { authenticateRequest } from "@/agent/lib/auth";
import { recordRevision } from "@/agent/lib/lab-store";
import { evaluatePatchPolicy } from "@/agent/lib/patch-policy";
import { GameSimulatorUnavailableError, loadGameCatalog } from "@/agent/lib/simulator-runner";
import type { BalancePatch } from "@/shared/contracts";

export async function POST(request: Request) {
  const principal = authenticateRequest(request);
  if (!principal) {
    return Response.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let body: { patch?: Partial<BalancePatch>; recordDenial?: boolean } = {};
  try {
    body = (await request.json()) as { patch?: Partial<BalancePatch>; recordDenial?: boolean };
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const catalog = await loadGameCatalog();
    const evaluation = evaluatePatchPolicy(body.patch, catalog);

    if (!evaluation.allowed && body.recordDenial !== false) {
      await recordRevision({
        revisionId: body.patch?.patchId || `denied-${crypto.randomBytes(3).toString("hex")}`,
        createdAt: new Date().toISOString(),
        patch: {
          patchId: body.patch?.patchId || "denied-patch",
          title: body.patch?.title || "Out-of-bounds patch",
          rationale: body.patch?.rationale || "",
          edits: (body.patch?.edits ?? []) as BalancePatch["edits"],
        },
        status: "policy_denied",
        denialReason: evaluation.reason,
      });
    }

    return Response.json(evaluation, {
      status: evaluation.allowed ? 200 : 422,
      headers: { "cache-control": "no-store" },
    });
  } catch (err) {
    const status = err instanceof GameSimulatorUnavailableError ? 503 : 500;
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status, headers: { "cache-control": "no-store" } },
    );
  }
}
