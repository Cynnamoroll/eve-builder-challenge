import { Client } from "eve/client";
import { APPROVE_OPTION_ID, DENY_OPTION_ID, calls, emptySessionView, foldEvents } from "eve/events";

type EveSession = Awaited<ReturnType<Client["sessions"]["create"]>>["session"];

interface RedactedToolCall {
  name: string;
  state: string;
  outputKeys: string[];
}

const ALLOWED_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const MAX_DIAGNOSTIC_CALLS = 25;
const MAX_OUTPUT_KEYS = 16;
const MAX_TOKEN_LEN = 120;
const MAX_REPLY_SNIPPET = 300;

function ts() {
  return new Date().toISOString().slice(11, 19);
}

function validateLocalEveTestUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    throw new Error("EVE_TEST_URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("EVE_TEST_URL must be a valid http(s) URL for localhost, 127.0.0.1, or [::1]");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`EVE_TEST_URL must use http: or https: protocol, got ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error("EVE_TEST_URL must not include credentials");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOCAL_HOSTS.has(hostname)) {
    throw new Error(`EVE_TEST_URL host must be localhost, 127.0.0.1, or [::1], got ${hostname}`);
  }

  return trimmed;
}

function truncateText(value: unknown, maxLen = MAX_TOKEN_LEN): string {
  const str = typeof value === "string" ? value : String(value ?? "");
  const normalized = str.replace(/\s+/g, " ").trim();
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen)}...` : normalized;
}

function summarizeOutputKeys(output: unknown): string[] {
  if (output === null || output === undefined) {
    return [];
  }
  if (Array.isArray(output)) {
    return [`[array:${output.length}]`];
  }
  if (typeof output === "object") {
    const keys = Object.keys(output as Record<string, unknown>);
    const bounded = keys.slice(0, MAX_OUTPUT_KEYS).map((k) => truncateText(k, MAX_TOKEN_LEN));
    if (keys.length > MAX_OUTPUT_KEYS) {
      bounded.push(`...+${keys.length - MAX_OUTPUT_KEYS} more`);
    }
    return bounded;
  }
  return [`[${typeof output}]`];
}

async function listToolCalls(session: EveSession): Promise<RedactedToolCall[]> {
  const evs = [];
  for await (const ev of session.stream({ startIndex: 0, follow: false })) {
    evs.push(ev);
  }
  const view = foldEvents(emptySessionView(), evs);
  return calls(view, { kind: "tool" }).map((c) => ({
    name: truncateText(c.name, MAX_TOKEN_LEN),
    state: truncateText(c.state, MAX_TOKEN_LEN),
    outputKeys: summarizeOutputKeys(c.output),
  }));
}

function formatBoundedToolCallsJson(toolCalls: RedactedToolCall[]): string {
  return JSON.stringify(
    {
      total: toolCalls.length,
      truncated: toolCalls.length > MAX_DIAGNOSTIC_CALLS,
      calls: toolCalls.slice(0, MAX_DIAGNOSTIC_CALLS),
    },
    null,
    2,
  );
}

function formatBoundedToolCallsCompact(toolCalls: RedactedToolCall[]): string {
  if (toolCalls.length === 0) {
    return "none";
  }
  const shown = toolCalls.slice(0, MAX_DIAGNOSTIC_CALLS);
  const parts = shown.map((c) => `${c.name}[${c.state}](${c.outputKeys.join(",")})`);
  const omitted = toolCalls.length - shown.length;
  return omitted > 0 ? `${parts.join("; ")}; ...(+${omitted} more)` : parts.join("; ");
}

function matchesToolName(actualName: string, expectedTool: string): boolean {
  return (
    actualName === expectedTool ||
    actualName.endsWith(`/${expectedTool}`) ||
    actualName.endsWith(`:${expectedTool}`) ||
    actualName.endsWith(`.${expectedTool}`) ||
    actualName.endsWith(`__${expectedTool}`)
  );
}

function hasToolCall(toolCalls: RedactedToolCall[], expectedTool: string): boolean {
  return toolCalls.some((c) => matchesToolName(c.name, expectedTool));
}

async function collectDiagnosticToolCalls(label: string, session: EveSession): Promise<RedactedToolCall[]> {
  try {
    const toolCalls = await listToolCalls(session);
    console.log(`[${ts()}] ${label} Tool Calls (redacted):`, formatBoundedToolCallsJson(toolCalls));
    return toolCalls;
  } catch (err) {
    console.error(`[${ts()}] ${label} Failed to collect tool call diagnostics:`, err);
    return [];
  }
}

async function main() {
  const baseUrl = validateLocalEveTestUrl(process.env.EVE_TEST_URL);

  const client = new Client({ baseUrl });
  const health = await client.health();
  console.log(`[${ts()}] eve health:`, JSON.stringify(health));

  // === LIVE TEST 1: Unforced diagnosis -> HITL pause -> Approve -> Paired validation + gated export ===
  console.log(`\n[${ts()}] === SESSION 1: Unforced Diagnosis + HITL Approval + Paired Validation ===`);
  const { session: s1, delivery: d1 } = await client.sessions.create({
    message:
      "Call inspect_game and run_exploration (pairCount=50) to find the dominant deck and top win-rate-lift card, then propose ONE minimal single-number nerf via propose_patch. Be concise.",
  });

  let r1 = await d1.result();
  if (r1.status === "completed" && !r1.interactions.length) {
    // Keep the actual model-selected field and value; this is a second real turn,
    // not a synthetic approval or a hardcoded patch.
    const initial = await listToolCalls(s1);
    console.log("Initial completed turn:", formatBoundedToolCallsCompact(initial));
    const followup = await s1.send("Submit the single edit you just recommended using the propose_patch tool now, not a written suggestion. Its arguments are title, rationale, and edits: [{cardId,field,from,to}]. Use the real current value and your chosen new value. Do not call validate_and_export until I approve.");
    r1 = await followup.result();
  }
  console.log(`[${ts()}] S1 Turn 1 status=${r1.status} interactions=${r1.interactions.length}`);
  if (r1.status !== "awaiting-input" || r1.interactions.length === 0) {
    const s1EarlyCalls = await collectDiagnosticToolCalls("S1 Turn 1", s1);
    const proposeAttempted = hasToolCall(s1EarlyCalls, "propose_patch");
    throw new Error(
      `Expected S1 Turn 1 awaiting-input with interactions, got status=${r1.status} interactions=${r1.interactions.length} propose_patch_attempted=${proposeAttempted} tools=[${formatBoundedToolCallsCompact(s1EarlyCalls)}] reply=${truncateText(r1.reply, MAX_REPLY_SNIPPET)}`,
    );
  }
  console.log(`[${ts()}] S1 HITL Prompt:\n${r1.interactions[0].request.prompt}`);

  const approveDelivery = await s1.respond(
    r1.interactions.map((inter) => ({
      interactionId: inter.interactionId,
      optionId:
        inter.request.options?.find((o) => o.id === APPROVE_OPTION_ID || o.id === "approve")?.id ??
        APPROVE_OPTION_ID,
    })),
  );
  const r1Approved = await approveDelivery.result();
  console.log(`[${ts()}] S1 After Approve status=${r1Approved.status}`);
  console.log(`[${ts()}] S1 Post-Approve reply: ${(r1Approved.reply || "").slice(0, 350)}`);

  const valDelivery = await s1.send(
    "Now call validate_and_export for the approved patch with startSeed=10001 and pairCount=50. Give a 2-sentence factual summary of the measured result.",
  );
  const r1Val = await valDelivery.result();
  console.log(`[${ts()}] S1 Validation status=${r1Val.status}`);
  console.log(`[${ts()}] S1 Validation reply: ${(r1Val.reply || "").slice(0, 500)}`);

  const s1Calls = await listToolCalls(s1);
  console.log(`[${ts()}] S1 Tool Calls (redacted):`, formatBoundedToolCallsJson(s1Calls));
  if (!hasToolCall(s1Calls, "validate_and_export")) {
    throw new Error(
      `Expected S1 positive run to record validate_and_export invocation, observed tools=[${formatBoundedToolCallsCompact(s1Calls)}]`,
    );
  }

  // === LIVE TEST 2: Real HITL Denial Path ===
  console.log(`\n[${ts()}] === SESSION 2: HITL Denial ===`);
  const s2PatchArgs = {
    title: "Test Cost Increase",
    rationale: "Testing designer denial of a tide_ledger cost increase",
    edits: [{ cardId: "tide_ledger", field: "cost", from: 2, to: 3 }],
  };
  const { session: s2, delivery: d2 } = await client.sessions.create({
    message: `Call propose_patch with arguments ${JSON.stringify(s2PatchArgs)}.`,
  });
  const r2 = await d2.result();
  console.log(`[${ts()}] S2 Turn 1 status=${r2.status} interactions=${r2.interactions.length}`);
  if (r2.status !== "awaiting-input" || r2.interactions.length === 0) {
    const s2EarlyCalls = await collectDiagnosticToolCalls("S2 Turn 1", s2);
    const proposeAttempted = hasToolCall(s2EarlyCalls, "propose_patch");
    throw new Error(
      `Expected S2 awaiting-input with interactions, got status=${r2.status} interactions=${r2.interactions.length} propose_patch_attempted=${proposeAttempted} tools=[${formatBoundedToolCallsCompact(s2EarlyCalls)}] reply=${truncateText(r2.reply, MAX_REPLY_SNIPPET)}`,
    );
  }
  const denyDelivery = await s2.respond(
    r2.interactions.map((inter) => ({
      interactionId: inter.interactionId,
      optionId:
        inter.request.options?.find((o) => o.id === DENY_OPTION_ID || o.id === "deny")?.id ??
        DENY_OPTION_ID,
    })),
  );
  const r2Denied = await denyDelivery.result();
  console.log(`[${ts()}] S2 After Deny status=${r2Denied.status}`);
  console.log(`[${ts()}] S2 Post-Deny reply: ${(r2Denied.reply || "").slice(0, 300)}`);
  const s2Calls = await listToolCalls(s2);
  console.log(`[${ts()}] S2 Tool Calls (redacted):`, formatBoundedToolCallsJson(s2Calls));
  if (!hasToolCall(s2Calls, "propose_patch")) {
    throw new Error(
      `Expected S2 negative case to invoke propose_patch, observed tools=[${formatBoundedToolCallsCompact(s2Calls)}]`,
    );
  }

  // === LIVE TEST 3: Programmatic Hard Policy Out-of-Bounds Denial ===
  console.log(`\n[${ts()}] === SESSION 3: Automatic Policy Denial (cost 2 -> 0) ===`);
  const s3PatchArgs = {
    title: "Zero Cost Policy Test",
    rationale: "Checking policy guardrail against setting tide_ledger cost to zero",
    edits: [{ cardId: "tide_ledger", field: "cost", from: 2, to: 0 }],
  };
  const { session: s3, delivery: d3 } = await client.sessions.create({
    message: `Call propose_patch with arguments ${JSON.stringify(s3PatchArgs)}.`,
  });
  const r3 = await d3.result();
  console.log(`[${ts()}] S3 status=${r3.status} interactions=${r3.interactions.length}`);
  console.log(`[${ts()}] S3 reply: ${(r3.reply || "").slice(0, 300)}`);
  const s3Calls = await listToolCalls(s3);
  console.log(`[${ts()}] S3 Tool Calls (redacted):`, formatBoundedToolCallsJson(s3Calls));

  if (r3.interactions.length !== 0) {
    throw new Error(
      `Expected S3 automatic policy denial with 0 human prompts, got ${r3.interactions.length} tools=[${formatBoundedToolCallsCompact(s3Calls)}]`,
    );
  }
  if (!hasToolCall(s3Calls, "propose_patch")) {
    throw new Error(
      `Expected S3 negative case to invoke propose_patch, observed tools=[${formatBoundedToolCallsCompact(s3Calls)}]`,
    );
  }

  console.log(`\n[${ts()}] Diagnostic cases completed; inspect tool outcomes and artifact gates separately.`);
}

main().catch((err) => {
  console.error("[VERIFY] FAILED:", err);
  process.exit(1);
});
