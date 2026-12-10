import { authenticateRequest, isAuthEnforced } from "@/agent/lib/auth";
import { readLabStore, readRecordedReplayBundle } from "@/agent/lib/lab-store";
import { isSimulatorAvailable, loadGameCatalog } from "@/agent/lib/simulator-runner";
import type { LabRuntimeStatus, LabStateResponse } from "@/shared/contracts";

async function detectLiveModelReadiness(): Promise<{
  available: boolean;
  label: string;
  reason?: string;
}> {
  const localBaseUrl = process.env.LOCAL_LLM_BASE_URL?.trim();
  const localModelId = process.env.LOCAL_LLM_MODEL?.trim() || "qwen3-4b-instruct";

  if (localBaseUrl) {
    // Probe loopback local LLM server /health (non-blocking, short timeout)
    try {
      const healthUrl = localBaseUrl.replace(/\/v1\/?$/, "") + "/health";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(healthUrl, { signal: controller.signal, cache: "no-store" });
      clearTimeout(timer);
      if (res.ok) {
        return {
          available: true,
          label: `local: ${localModelId} (${localBaseUrl})`,
        };
      }
      return {
        available: false,
        label: `local: ${localModelId}`,
        reason: `LOCAL_LLM_BASE_URL (${localBaseUrl}) returned HTTP ${res.status}. Start the local model server before running live eve chat turns.`,
      };
    } catch {
      return {
        available: false,
        label: `local: ${localModelId}`,
        reason: `LOCAL_LLM_BASE_URL (${localBaseUrl}) is not reachable right now. Start the local llama-server or use Recorded Replay Mode.`,
      };
    }
  }

  const gatewayModel = process.env.EVE_GATEWAY_MODEL?.trim() || "openai/gpt-5-mini";
  const hasGatewayOrOidc = Boolean(
    process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN,
  );
  const hasDirectProvider = Boolean(
    process.env.OPENAI_API_KEY ||
      process.env.ANTHROPIC_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  );

  if (hasGatewayOrOidc || hasDirectProvider) {
    return { available: true, label: gatewayModel };
  }

  return {
    available: false,
    label: gatewayModel,
    reason:
      "No local LLM (LOCAL_LLM_BASE_URL) or verified cloud model credential is active. Deterministic simulator runs, policy gates, paired validation, PDF/CSV exports, and Recorded Replay Mode work without mocks.",
  };
}

export async function GET(request: Request) {
  const principal = authenticateRequest(request);
  const authRequired = isAuthEnforced();
  const [simStatus, modelStatus, replayBundle] = await Promise.all([
    isSimulatorAvailable(),
    detectLiveModelReadiness(),
    readRecordedReplayBundle(),
  ]);

  const status: LabRuntimeStatus = {
    gameReady: simStatus.ready,
    gameError: simStatus.error,
    authRequired,
    authenticated: Boolean(principal),
    liveAgentAvailable: modelStatus.available,
    liveModelLabel: modelStatus.label,
    liveAgentReason: modelStatus.reason,
    sandboxMode: process.env.VERCEL ? "vercel_sandbox" : "host_sandbox",
    blobConfigured: Boolean(
      process.env.BLOB_READ_WRITE_TOKEN && process.env.PLAYTESTFORGE_ENABLE_BLOB === "1",
    ),
    recordedReplayAvailable: Boolean(replayBundle),
  };

  if (!principal) {
    const locked: LabStateResponse = {
      status,
      catalog: null,
      latestExploration: null,
      revisions: [],
      usedValidationSeeds: [],
    };
    return Response.json(locked, { status: 200, headers: { "cache-control": "no-store" } });
  }

  const [catalog, store] = await Promise.all([
    simStatus.ready ? loadGameCatalog().catch(() => null) : Promise.resolve(null),
    readLabStore(),
  ]);

  const payload: LabStateResponse = {
    status,
    catalog,
    latestExploration: store.latestExploration,
    revisions: store.revisions,
    usedValidationSeeds: store.usedValidationSeeds,
  };

  return Response.json(payload, { headers: { "cache-control": "no-store" } });
}
