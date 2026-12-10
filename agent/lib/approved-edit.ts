import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BalancePatch } from "../../shared/contracts";

// Written only by the tool body after eve's explicit approval succeeds.
// Bind the grant to the session and complete numeric edit, never model-supplied approval prose.
function fileFor(sessionId: string, patch: BalancePatch) {
  const digest = createHash("sha256").update(JSON.stringify([
    sessionId, patch.patchId, patch.edits.map(e => [e.cardId, e.field, e.from, e.to]),
  ])).digest("hex");
  return path.join(process.cwd(), ".playtestforge-data", "approvals", digest);
}
export async function rememberApprovedEdit(sessionId: string, patch: BalancePatch) {
  const file = fileFor(sessionId, patch);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, "approved\n", { mode: 0o600 });
}
export async function hasApprovedEdit(sessionId: string, patch: BalancePatch) {
  try {return (await readFile(fileFor(sessionId, patch), "utf8")) === "approved\n";}
  catch {return false;}
}
