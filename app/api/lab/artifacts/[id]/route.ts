import fs from "node:fs/promises";
import path from "node:path";
import { authenticateRequest } from "@/agent/lib/auth";
import { readLocalArtifact } from "@/agent/lib/exporters";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const principal = authenticateRequest(request);
  if (!principal) {
    return Response.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const { id } = await context.params;
  const url = new URL(request.url);
  const formatParam = url.searchParams.get("format");
  const format: "pdf" | "csv" = formatParam === "csv" ? "csv" : "pdf";

  if (id === "sample-tide-ledger-draw-0") {
    const filename =
      format === "pdf"
        ? "harbor-guild-tide-ledger-draw-0.pdf"
        : "harbor-guild-tide-ledger-draw-0.csv";
    const samplePath = path.join(
      /*turbopackIgnore: true*/ process.cwd(),
      "shared",
      "sample-exports",
      filename,
    );
    try {
      const bytes = await fs.readFile(samplePath);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "content-type": format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    } catch {
      return Response.json(
        { ok: false, error: "Sample export not found." },
        { status: 404, headers: { "cache-control": "no-store" } },
      );
    }
  }

  const artifact = await readLocalArtifact(id, format);
  if (!artifact) {
    return Response.json(
      { ok: false, error: "Artifact not found or export was not generated." },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  return new Response(new Uint8Array(artifact.bytes), {
    status: 200,
    headers: {
      "content-type": artifact.contentType,
      "content-disposition": `attachment; filename="${artifact.filename}"`,
      "cache-control": "no-store",
    },
  });
}
