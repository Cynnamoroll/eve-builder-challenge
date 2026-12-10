// Service-layer checks. Separate live eve tests establish actual approval behavior.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { demoStudy, evaluateTrusted } from "../agent/lib/study-adapters.ts";
import { applyApprovedEdit, assessEdit, inspectStudy } from "../agent/lib/study-service.ts";
import { importStudy, loadStudy, reserveHoldout } from "../agent/lib/study-store.ts";
import { TrialSchema, approvalDigest, checkEdit, parseStudy, studyDigest, summarize } from "../shared/balance-study.ts";

async function main(): Promise<void> {
  const prevCwd = process.cwd();
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "playtestforge-"));
  process.chdir(tempDir);
  try {
    const harbor = demoStudy("harbor-guild");
    const tideEdit = { id: "tide_ledger.draw", from: 1, to: 0 };
    const refundEdit = { id: "tide_ledger.coinRefund", from: 2, to: 1 };
    const tide = evaluateTrusted(harbor, tideEdit, 20001);
    assert.ok(tide);
    assert.ok(!tide.passed && tide.sampleCountPerArm === 1200 && Math.abs(tide.before - 0.90125) <= 0.001 && Math.abs(tide.after - 0.47125) <= 0.001);
    assert.deepEqual(harbor.profile.metric.target, [0.45,0.55]);
    assert.match(tide.note, /smuggler vs merchant/i);
    const refund = evaluateTrusted(harbor, refundEdit, 10001);
    assert.ok(refund);
    assert.equal(refund.passed, false);
    console.log("harbor tide:", tide.before, "->", tide.after, "n=", tide.sampleCountPerArm, "passed=", tide.passed);
    console.log("harbor refund:", refund.before, "->", refund.after, "n=", refund.sampleCountPerArm, "passed=", refund.passed);
    const race = demoStudy("trial-race");
    const paceEdit = { id: "pace", from: 8, to: 10 };
    const raceDigest = studyDigest(race);
    await inspectStudy("trial-race");
    const raceInput = { studyKey: "trial-race", expectedStudyDigest: raceDigest, edit: paceEdit };
    assert.equal((await assessEdit(raceInput)).ok, true);
    const run1 = await applyApprovedEdit(raceInput, "session-race-1");
    assert.equal(run1.state, "validated");
    assert.ok(run1.trial);
    assert.ok(run1.trial.startSeed >= 30001 && run1.trial.sampleCountPerArm === 200 && run1.trial.passed && run1.receipt);
    const run2 = await applyApprovedEdit(raceInput, "session-race-2");
    assert.equal(run2.state, "validated");
    assert.ok(run2.trial);
    assert.ok(run2.trial.startSeed > run1.trial.endSeed);
    const holdout = await reserveHoldout(race);
    assert.ok(holdout > run2.trial.endSeed);
    console.log("race run1:", run1.state, run1.trial.startSeed, "..", run1.trial.endSeed, run1.trial.before, "->", run1.trial.after);
    console.log("race run2:", run2.state, run2.trial.startSeed, "..", run2.trial.endSeed, "holdout:", holdout);
    assert.equal((await assessEdit({ ...raceInput, expectedStudyDigest: "invalid-digest" })).ok, false);
    assert.equal((await assessEdit({ ...raceInput, expectedStudyDigest: studyDigest(harbor) })).ok, false);
    await assert.rejects(() => applyApprovedEdit({ ...raceInput, expectedStudyDigest: studyDigest(harbor) }, "session-bad"));
    assert.equal((await assessEdit({...raceInput, edit:{...paceEdit,to:30}})).ok,false);
    const observed = structuredClone(harbor);
    observed.data.source = "observed";
    assert.equal(evaluateTrusted(observed, tideEdit, 20001), null);
    const obsKey = await importStudy(observed);
    const loadedObs = await loadStudy(obsKey);
    assert.equal(loadedObs.profile.gameId, harbor.profile.gameId);
    const obsRes = await applyApprovedEdit({ studyKey: obsKey, expectedStudyDigest: studyDigest(loadedObs), edit: tideEdit }, "session-obs");
    assert.ok(obsRes.state === "hypothesis-only" && obsRes.trial === null);
    console.log("observed:", obsKey, obsRes.state, "trial=", obsRes.trial);
    const group = race.profile.metric.group;
    const onTarget = structuredClone(race);
    onTarget.data.rows = onTarget.data.rows.map((r) => (r.group === group ? { ...r, value: 52 } : r));
    const onSum = summarize(onTarget);
    assert.ok(onSum.state === "on-target" && onSum.sampleCount > 0 && onSum.missing === 0 && onSum.mean === 52);
    assert.throws(() => checkEdit(onTarget, paceEdit));
    const insufficient = structuredClone(race);
    insufficient.data.rows = insufficient.data.rows.map((r) => (r.group === group ? { ...r, value: null } : r));
    const insSum = summarize(insufficient);
    assert.ok(insSum.state === "insufficient" && insSum.sampleCount === 0 && insSum.missing > 0 && insSum.mean === null);
    assert.throws(() => checkEdit(insufficient, paceEdit));
    console.log("summaries:", onSum, insSum);
    const dup = structuredClone(race);
    assert.ok(dup.data.rows[0]);
    dup.data.rows.push({ ...dup.data.rows[0] });
    for (const bad of [{ ...race, data:{...race.data,gameId:"other"} }, { ...race, data:{...race.data,rulesVersion:"v999"} }, dup, { ...structuredClone(race), extraField: true }]) {
      assert.throws(() => parseStudy(bad));
    }
    const baseApp = approvalDigest(race, "sess-a", paceEdit);
    assert.notEqual(raceDigest, studyDigest(onTarget));
    assert.notEqual(baseApp, approvalDigest(onTarget, "sess-a", paceEdit));
    assert.notEqual(baseApp, approvalDigest(race, "sess-a", { id: "pace", from: 8, to: 11 }));
    assert.notEqual(baseApp, approvalDigest(race, "sess-b", paceEdit));

    // Non-card win/loss study (arena-duel) through the exact same inspect/assess/approval/trial path
    const arena = demoStudy("arena-duel");
    const arenaDigest = studyDigest(arena);
    const arenaInspect = await inspectStudy("arena-duel");
    assert.equal(arenaInspect.studyKey, "arena-duel");
    assert.equal(arenaInspect.studyDigest, arenaDigest);
    assert.equal(arenaInspect.provenance.trustedBuiltin, true);
    assert.equal(arenaInspect.provenance.evaluationMode, "trusted-simulator");
    assert.equal(arenaInspect.summary.state, "off-target");
    assert.equal(arenaInspect.summary.sampleCount, 400);
    assert.equal(arenaInspect.summary.missing, 0);
    assert.equal(arenaInspect.summary.totalRows, 800);
    assert.deepEqual(arenaInspect.summary.target, [0.45, 0.55]);
    assert.ok(arenaInspect.summary.mean !== null && arenaInspect.summary.mean > 0.85);

    const strikePassEdit = { id: "vanguard.strike_damage", from: 12, to: 10 };
    const strikeWeakEdit = { id: "vanguard.strike_damage", from: 12, to: 11 };
    const strikeOverNerf = { id: "vanguard.strike_damage", from: 12, to: 9 };
    const armorWeakEdit = { id: "vanguard.armor", from: 2, to: 1 };

    const arenaPass = await applyApprovedEdit(
      { studyKey: "arena-duel", expectedStudyDigest: arenaDigest, edit: strikePassEdit },
      "session-arena-pass",
    );
    assert.equal(arenaPass.state, "validated");
    assert.ok(arenaPass.trial);
    TrialSchema.parse(arenaPass.trial);
    assert.equal(arenaPass.trial.passed, true);
    assert.equal(arenaPass.trial.sampleCountPerArm, 400);
    assert.equal(arenaPass.trial.startSeed, 30001);
    assert.equal(arenaPass.trial.endSeed, 30200);
    assert.equal(arenaPass.trial.before, 0.8675);
    assert.equal(arenaPass.trial.after, 0.4875);

    const arenaWeak = await applyApprovedEdit(
      { studyKey: "arena-duel", expectedStudyDigest: arenaDigest, edit: strikeWeakEdit },
      "session-arena-weak",
    );
    assert.equal(arenaWeak.state, "failed");
    assert.ok(arenaWeak.trial && arenaWeak.trial.passed === false);
    assert.equal(arenaWeak.trial.startSeed, 30201);
    assert.equal(arenaWeak.trial.endSeed, 30400);
    assert.equal(arenaWeak.trial.before, 0.8975);
    assert.equal(arenaWeak.trial.after, 0.7325);

    const arenaOver = evaluateTrusted(arena, strikeOverNerf, 30401);
    assert.ok(arenaOver && arenaOver.passed === false);
    assert.equal(arenaOver.startSeed, 30401);
    assert.equal(arenaOver.endSeed, 30600);
    assert.equal(arenaOver.before, 0.8925);
    assert.equal(arenaOver.after, 0.22);

    const arenaArmor = evaluateTrusted(arena, armorWeakEdit, 30401);
    assert.ok(arenaArmor && arenaArmor.passed === false);
    assert.equal(arenaArmor.startSeed, 30401);
    assert.equal(arenaArmor.endSeed, 30600);
    assert.equal(arenaArmor.before, 0.8925);
    assert.equal(arenaArmor.after, 0.76);

    // Low-cost drift & public hygiene guard on docs/game-studies.md
    const guideText = await readFile(path.join(prevCwd, "docs", "game-studies.md"), "utf8");
    const fmtPct = (v: number) => `${(v * 100).toFixed(2)}%`;
    for (const expected of [
      `30001..30200`,
      fmtPct(arenaPass.trial.before),
      fmtPct(arenaPass.trial.after),
      `30201..30400`,
      fmtPct(arenaWeak.trial.after),
      `30401..30600`,
      fmtPct(arenaOver.after),
      fmtPct(arenaArmor.after),
    ]) {
      assert.ok(guideText.includes(expected), `docs/game-studies.md missing verified Arena Duel value: ${expected}`);
    }
    assert.doesNotMatch(guideText, /session_[A-Z0-9]{20,}/, "docs/game-studies.md must not contain full unredacted session IDs");
    assert.doesNotMatch(guideText, /ledger\/evidence\/|\/home\/|\/tmp\//, "docs/game-studies.md must not leak private paths");

    // Cross-game digest isolation & bounds checks
    assert.equal((await assessEdit({ studyKey: "arena-duel", expectedStudyDigest: studyDigest(harbor), edit: strikePassEdit })).ok, false);
    assert.equal((await assessEdit({ studyKey: "arena-duel", expectedStudyDigest: arenaDigest, edit: { id: "vanguard.strike_damage", from: 12, to: 20 } })).ok, false);
    assert.notEqual(approvalDigest(arena, "sess-a", strikePassEdit), approvalDigest(harbor, "sess-a", tideEdit));

    // Historical-only non-card win/loss logs example (must remain hypothesis-only, trial=null, no holdout)
    const rawWinLossLogs = JSON.parse(await readFile(path.join(prevCwd, "examples", "win-loss-logs-only.json"), "utf8"));
    const logsKey = await importStudy(rawWinLossLogs);
    const logsInspect = await inspectStudy(logsKey);
    assert.equal(logsInspect.provenance.trustedBuiltin, false);
    assert.equal(logsInspect.provenance.evaluationMode, "hypothesis-only");
    assert.equal(logsInspect.summary.source, "observed");
    assert.equal(logsInspect.summary.state, "off-target");
    assert.equal(logsInspect.summary.sampleCount, 24);
    assert.equal(logsInspect.summary.missing, 1);
    const logsOutcome = await applyApprovedEdit(
      { studyKey: logsKey, expectedStudyDigest: logsInspect.studyDigest, edit: { id: "striker.base_damage", from: 18, to: 16 } },
      "session-logs-only",
    );
    assert.equal(logsOutcome.state, "hypothesis-only");
    assert.equal(logsOutcome.trial, null);
    console.log(
      "arena-duel:",
      arenaPass.state,
      arenaPass.trial.startSeed,
      "..",
      arenaPass.trial.endSeed,
      arenaPass.trial.before,
      "->",
      arenaPass.trial.after,
      "weakPassed=",
      arenaWeak.trial.passed,
      "logsOnly=",
      logsOutcome.state,
    );
    console.log("digests:", raceDigest.slice(0, 12), arenaDigest.slice(0, 12), baseApp.slice(0, 12), "validation=ok");
  } finally {
    process.chdir(prevCwd);
    await rm(tempDir, { recursive: true, force: true });
  }
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
