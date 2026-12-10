import { authenticateRequest } from "@/agent/lib/auth";
import { readRecordedReplayBundle } from "@/agent/lib/lab-store";

export async function GET(request: Request) {
  const principal = authenticateRequest(request);
  if (!principal) {
    return Response.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const bundle = await readRecordedReplayBundle();
  if (!bundle) {
    return Response.json(
      {
        ok: false,
        error:
          "No recorded replay bundle has been captured yet. Run a live local simulation first to capture verified telemetry.",
      },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  return Response.json(bundle, { headers: { "cache-control": "no-store" } });
}
