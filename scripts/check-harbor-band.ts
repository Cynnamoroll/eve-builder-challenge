import assert from "node:assert/strict";
import { DEFAULT_VALIDATION_GATE, type BalancePatch } from "../shared/contracts.ts";
import { runPairedValidation } from "../game/simulate.ts";
import { exportPrintAndPlayPdf } from "../game/export-pdf.ts";
import { demoStudy } from "../agent/lib/study-adapters.ts";
import { studyDigest, summarize } from "../shared/balance-study.ts";

async function main() {
  const study = demoStudy("harbor-guild");
  assert.deepEqual(study.profile.metric.target, [0.45, 0.55]);
  assert.notEqual(studyDigest(study), "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3");
  assert.deepEqual(demoStudy("trial-race").profile.metric.target, [50,54]);
  const policy = DEFAULT_VALIDATION_GATE;
  assert.deepEqual([policy.minMatchupWinRate, policy.maxMatchupWinRate], study.profile.metric.target);
  const expected = (r:number) => r >= 0.45 && r <= 0.55;
  const patch: BalancePatch = {patchId:"band-recheck",title:"Remove bonus draw", rationale:"Compare prior matched seed batches under the new policy.",edits:[{cardId:"tide_ledger",field:"draw",from:1,to:0}]};
  const batches=[];
  for (const startSeed of [20001,30001,30201]) {
    const options = {patch,splitKind:"retune_validation" as const, startSeed,pairCount:200};
    const report=runPairedValidation(options);
    const rates = Object.fromEntries([
      ...Object.entries(report.patched.archetypeWinRates).map(([a,v])=>["archetype_wr_"+a,v.mean] as const),
      ...report.matchupDeltas.map(m=>["matchup_wr_"+m.deckA+"_vs_"+m.deckB,m.patchedWinRate] as const)
    ]);
    assert.equal(Object.keys(rates).length,6);
    for(const [id,v] of Object.entries(rates)) assert.equal(report.gate.checks.find(c=>c.id===id)?.passed,expected(v));
    assert.equal(report.gate.exportAllowed,report.gate.checks.every(c=>c.passed));
    if(!report.gate.passed) await assert.rejects(()=>exportPrintAndPlayPdf({validationReport:report}),/Refusing to export/i);
    if(startSeed===20001){
      assert.equal(rates.matchup_wr_smuggler_vs_merchant,0.4325);
      assert.equal(report.gate.exportAllowed,false);
      assert.equal(report.gate.checks.filter(c=>!c.passed).length,1);
      // Exercise the simulator's actual guild and matchup comparisons at equality
      // and just outside it, without replacing the frozen game or inventing matches.
      for(const [id,lo,hi] of [["archetype_wr_smuggler","minArchetypeWinRate","maxArchetypeWinRate"],["matchup_wr_smuggler_vs_merchant","minMatchupWinRate","maxMatchupWinRate"]] as const){
        const exact=rates[id];
        for(const [key,val,pass] of [[lo,exact,true],[hi,exact,true],[lo,exact+0.00001,false],[hi,exact-0.00001,false]] as const){
          const boundary=runPairedValidation({...options,bootstrapResamples:20,gatePolicy:{...policy,[lo]:0,[hi]:1,[key]:val}});
          assert.equal(boundary.gate.checks.find(c=>c.id===id)?.passed,pass);
        }
      }
    }
    batches.push({startSeed,endSeed:startSeed+199,rates,checks:report.gate.checks,exportAllowed:report.gate.exportAllowed});
  }
  for(const n of [0.44999,0.45,0.55,0.55001]){
    const st=structuredClone(study);st.profile.metric.minSamples=1;st.data.rows=[{matchId:"boundary",group:"smuggler",value:n}];
    assert.equal(summarize(st).state,expected(n)?"on-target":"off-target");
  }
  console.log(JSON.stringify({policy,studyDigest:studyDigest(study),batches},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
