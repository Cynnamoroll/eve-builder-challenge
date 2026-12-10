import { authenticateRequest } from "@/agent/lib/auth";
import { recordExploration } from "@/agent/lib/lab-store";
import {
  GameSimulatorUnavailableError,
  runExplorationSimulation,
} from "@/agent/lib/simulator-runner";
import { DEFAULT_SPLITS } from "@/shared/contracts";

export async function POST(request: Request) {
  const principal = authenticateRequest(request);
  if (!principal) {
    return Response.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let body: { startSeed?: number; pairCount?: number } = {};
  try {
    body = (await request.json()) as { startSeed?: number; pairCount?: number };
  } catch {
    // Allow empty body with defaults
  }

  const startSeed =
    typeof body.startSeed === "number" && Number.isInteger(body.startSeed) && body.startSeed >= 1
      ? body.startSeed
      : DEFAULT_SPLITS.exploration.startSeed;
  const pairCount =
    typeof body.pairCount === "number" &&
    Number.isInteger(body.pairCount) &&
    body.pairCount >= 10 &&
    body.pairCount <= 500
      ? body.pairCount
      : DEFAULT_SPLITS.exploration.pairCount;

  try {
    const summary = await runExplorationSimulation({
      split: "exploration",
      startSeed,
      pairCount,
    });
    await recordExploration(summary);
    return Response.json(summary, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const status = err instanceof GameSimulatorUnavailableError ? 503 : 500;
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status, headers: { "cache-control": "no-store" } },
    );
  }
}
