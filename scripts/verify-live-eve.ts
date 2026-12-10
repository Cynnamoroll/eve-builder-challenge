import { Client } from "eve/client";
import { APPROVE_OPTION_ID, DENY_OPTION_ID, calls, emptySessionView, foldEvents } from "eve/events";

function ts() {
  return new Date().toISOString().slice(11, 19);
}

async function listToolCalls(session: Awaited<ReturnType<Client["sessions"]["create"]>>["session"]) {
  const evs = [];
  for await (const ev of session.stream({ startIndex: 0, follow: false })) {
    evs.push(ev);
  }
  const view = foldEvents(emptySessionView(), evs);
  return calls(view, { kind: "tool" }).map((c) => ({
    name: c.name,
    state: c.state,
    input: c.input,
    outputSummary:
      typeof c.output === "object" && c.output !== null
        ? Object.keys(c.output as Record<string, unknown>)
        : typeof c.output,
  }));
}

async function main() {
  const baseUrl = process.env.EVE_TEST_URL;
  if (!baseUrl) throw new Error("EVE_TEST_URL is required");

  const client = new Client({ baseUrl });
  const health = await client.health();
  console.log(`[${ts()}] eve health:`, JSON.stringify(health));

  // === LIVE TEST 1: Unforced diagnosis -> HITL pause -> Approve -> Paired validation + gated export ===
  console.log(`\n[${ts()}] === SESSION 1: Unforced Diagnosis + HITL Approval + Paired Validation ===`);
  const { session: s1, delivery: d1 } = await client.sessions.create({
    message:
      "Call inspect_game and run_exploration (pairCount=50) to find the dominant deck and top win-rate-lift card, then propose ONE minimal single-number nerf via propose_patch. Be concise.",
  });

  const r1 = await d1.result();
  console.log(`[${ts()}] S1 Turn 1 status=${r1.status} interactions=${r1.interactions.length}`);
  if (r1.status !== "awaiting-input" || r1.interactions.length === 0) {
    throw new Error(`Expected S1 Turn 1 awaiting-input, got ${r1.status}: ${r1.reply}`);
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
  console.log(`[${ts()}] S1 Tool Calls:`, JSON.stringify(s1Calls, null, 2));

  // === LIVE TEST 2: Real HITL Denial Path ===
  console.log(`\n[${ts()}] === SESSION 2: HITL Denial ===`);
  const { session: s2, delivery: d2 } = await client.sessions.create({
    message:
      "Call propose_patch with cardId='tide_ledger', field='cost', from=2, to=3, title='Test Cost Increase', rationale='Testing designer denial'.",
  });
  const r2 = await d2.result();
  console.log(`[${ts()}] S2 Turn 1 status=${r2.status} interactions=${r2.interactions.length}`);
  if (r2.status !== "awaiting-input" || r2.interactions.length === 0) {
    throw new Error(`Expected S2 awaiting-input, got ${r2.status}: ${r2.reply}`);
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
  console.log(`[${ts()}] S2 Tool Calls:`, JSON.stringify(s2Calls, null, 2));

  // === LIVE TEST 3: Programmatic Hard Policy Out-of-Bounds Denial ===
  console.log(`\n[${ts()}] === SESSION 3: Automatic Policy Denial (cost 2 -> 0) ===`);
  const { session: s3, delivery: d3 } = await client.sessions.create({
    message:
      "Call propose_patch with cardId='tide_ledger', field='cost', from=2, to=0, title='Zero Cost Policy Test', rationale='Checking guardrail'.",
  });
  const r3 = await d3.result();
  console.log(`[${ts()}] S3 status=${r3.status} interactions=${r3.interactions.length}`);
  console.log(`[${ts()}] S3 reply: ${(r3.reply || "").slice(0, 300)}`);
  const s3Calls = await listToolCalls(s3);
  console.log(`[${ts()}] S3 Tool Calls:`, JSON.stringify(s3Calls, null, 2));

  if (r3.interactions.length !== 0) {
    throw new Error(`Expected S3 automatic policy denial with 0 human prompts, got ${r3.interactions.length}`);
  }

  console.log(`\n[${ts()}] ALL 3 LIVE EVE VERIFICATION SESSIONS PASSED!`);
}

main().catch((err) => {
  console.error("[VERIFY] FAILED:", err);
  process.exit(1);
});
