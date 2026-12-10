import assert from "node:assert/strict";
import { Client } from "eve/client";
import { APPROVE_OPTION_ID, DENY_OPTION_ID, calls, emptySessionView, foldEvents } from "eve/events";
import type { InspectStudyResult, ApplyApprovedEditResult } from "../agent/lib/study-service.ts";

type Session = Awaited<ReturnType<Client["sessions"]["create"]>>["session"];
async function persisted(session: Session) {
  const events = [];
  for await (const event of session.stream({startIndex: 0, follow: false})) events.push(event);
  return calls(foldEvents(emptySessionView(), events), {kind:"tool"});
}
function unwrap<T>(value: unknown): T {
  if (typeof value === "string") return JSON.parse(value) as T;
  if (value && typeof value === "object" && "type" in value && "value" in value) return unwrap(value.value);
  return value as T;
}
async function main() {
  const key = process.env.STUDY_KEY ?? "trial-race";
  const decision = process.env.DECISION ?? "approve";
  assert(["approve","deny"].includes(decision));
  assert(["trial-race","harbor-guild","arena-duel"].includes(key) || /^[0-9a-f]{64}$/.test(key));
  const baseUrl = process.env.EVE_TEST_URL ?? "http://127.0.0.1:2138/eve/v1";
  assert.match(baseUrl, /^http:\/\/127\.0\.0\.1:\d+(?:\/eve\/v1)?$/, "EVE_TEST_URL must be loopback 127.0.0.1 only");
  const client = new Client({baseUrl});
  const {session,delivery} = await client.sessions.create({message:`Inspect study "${key}" using inspect_study once. Report the metric and target group counts. Do not call any other tool or propose a trial yet.`});
  const first = await delivery.result();
  const inspected = await persisted(session);
  console.log("Inspection",session.id,first.status,inspected.map(c=>[c.name,c.state]));
  assert.equal(first.status,"completed");
  assert.equal(inspected.length,1);
  assert.equal(inspected[0].name,"inspect_study");
  assert.equal(inspected[0].state,"completed");
  const study = unwrap<InspectStudyResult>(inspected[0].output);
  assert.equal(study.studyKey,key);
  assert.match(study.studyDigest,/^[0-9a-f]{64}$/);
  assert(!/"rows"\s*:/.test(JSON.stringify(study)));
  assert.equal(study.summary.state,"off-target");
  const edit = process.env.STUDY_EDIT_JSON
    ? (JSON.parse(process.env.STUDY_EDIT_JSON) as { id: string; from: number; to: number })
    : key === "harbor-guild"
      ? { id: "tide_ledger.draw", from: 1, to: 0 }
      : key === "trial-race"
        ? { id: "pace", from: 8, to: 10 }
        : key === "arena-duel"
          ? { id: "vanguard.strike_damage", from: 12, to: 10 }
          : study.profile.gameId === "bastion-skirmish"
            ? { id: "striker.base_damage", from: 18, to: 16 }
            : { id: "wave_count", from: 8, to: 7 };
  const input = {studyKey:key,scopeLabel:study.scopeLabel,expectedStudyDigest:study.studyDigest,edit};
  const request = await session.send(`Controlled integration check. Call trial_study_edit exactly once with ${JSON.stringify(input)}. After I respond, report only that call's result; do not use additional tools. This checks the integration, not your independent choice of parameter.`);
  const pending = await request.result();
  const before = await persisted(session);
  console.log("Before response",pending.status,before.map(c=>[c.name,c.state]));
  assert.equal(pending.status,"awaiting-input");
  assert.equal(pending.interactions.length,1);
  const interaction = pending.interactions[0];
  const prompt = interaction.request.prompt;
  assert(prompt.includes(study.scopeLabel));
  assert(prompt.includes(key) && prompt.includes(study.studyDigest) && prompt.includes(edit.id) && prompt.includes(`${edit.from} -> ${edit.to}`));
  const trials = before.filter(c=>c.name==="trial_study_edit");
  assert.equal(trials.length,1);
  assert.deepEqual(trials[0].input,input);
  assert.notEqual(trials[0].state,"completed");
  const response = await session.respond([{interactionId:interaction.interactionId,optionId:decision==="approve"?APPROVE_OPTION_ID:DENY_OPTION_ID}]);
  const final = await response.result();
  const after = await persisted(session);
  console.log("After test-driver response",final.status,after.map(c=>[c.name,c.state]));
  assert.equal(final.status,"completed");
  assert.equal(final.interactions.length,0);
  const settled = after.filter(c=>c.name==="trial_study_edit");
  assert.equal(settled.length,1);
  assert.equal(after.length,2);
  const tool = settled[0];
  let outcome: unknown;
  if(decision==="approve"){
    assert.equal(tool.state,"completed");
    const out = unwrap<ApplyApprovedEditResult>(tool.output);
    assert.equal(out.provenance.studyDigest,study.studyDigest);
    assert.equal(out.provenance.sessionId,session.id);
    assert.equal(out.provenance.liveWritePerformed,false);
    assert.equal(out.change.tunableId,edit.id);
    assert.equal(out.change.from,edit.from); assert.equal(out.change.to,edit.to);
    assert.deepEqual(out.target.range,study.summary.target);
    if (key===study.profile.gameId) {
      assert(out.trial && out.trial.startSeed>=30001 && out.trial.source==="simulated");
      assert.equal(out.state,out.trial.passed?"validated":"failed");
    } else { assert.equal(out.state,"hypothesis-only"); assert.equal(out.trial,null); }
    outcome = {state:out.state,trial:out.trial,receipt:out.receipt,change:out.change,limits:out.limits};
  } else {
    assert.equal(tool.state,"rejected");
    assert(!JSON.stringify(tool.output??{}).includes("approvalReceipt"));
    outcome = {state:"denied",trial:null};
  }
  console.log(JSON.stringify({driver:"automated test driver, not a human",sessionId:session.id,decision,prompt,profile:study.profile,summary:study.summary,outcome},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
