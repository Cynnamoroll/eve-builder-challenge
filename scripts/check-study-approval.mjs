// Run with tsx. Exercise the actual eve tool callbacks, not an imitation
// of the runtime approval UI. check-live-study.ts covers the framework pause.
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import trial from "../agent/tools/trial_study_edit.ts";
import { inspectStudy } from "../agent/lib/study-service.ts";

const cwd = process.cwd();
const temp = await mkdtemp(path.join(tmpdir(), "ptf-stale-policy-"));
try {
  process.chdir(temp);
  const { scopeLabel, studyDigest } = await inspectStudy("harbor-guild");
  const input = {
    studyKey: "harbor-guild", scopeLabel, expectedStudyDigest: studyDigest,
    edit: { id: "tide_ledger.draw", from: 1, to: 0 },
  };
  const old = "a9cd1bd4f5bab913a3bb13da9f90fcc089dc5b7f231848eef2d7448a67e01cc3";
  const request = toolInput => trial.approval.request({ toolInput });
  const context = { session: { id: "isolated-regression-check" } };
  for (const [invalid, reason] of [
    [{ ...input, expectedStudyDigest: old }, /digest mismatch/i],
    [{ ...input, scopeLabel: scopeLabel.replace("1.0.0", "0.9.0") }, /label changed|identity no longer matches/i],
  ]) {
    const result = await request(invalid);
    assert.equal(result.type, "denied");
    assert.match(result.reason, reason);
    await assert.rejects(() => trial.execute(invalid, context), reason);
  }
  assert.equal(await request(input), "user-approval");
  assert.equal(await request(input), "user-approval");

  // Also check non-card win/loss study (arena-duel) through the exact same approval gate
  const arenaInspect = await inspectStudy("arena-duel");
  const arenaInput = {
    studyKey: "arena-duel",
    scopeLabel: arenaInspect.scopeLabel,
    expectedStudyDigest: arenaInspect.studyDigest,
    edit: { id: "vanguard.strike_damage", from: 12, to: 10 },
  };
  for (const [invalid, reason] of [
    [{ ...arenaInput, expectedStudyDigest: studyDigest }, /digest mismatch/i],
    [{ ...arenaInput, scopeLabel: arenaInspect.scopeLabel.replace("1.0.0", "0.9.0") }, /label changed|identity no longer matches/i],
  ]) {
    const result = await request(invalid);
    assert.equal(result.type, "denied");
    assert.match(result.reason, reason);
    await assert.rejects(() => trial.execute(invalid, context), reason);
  }
  assert.equal(await request(arenaInput), "user-approval");

  await assert.rejects(readdir(path.join(temp, ".playtestforge-data", "holdouts")), { code: "ENOENT" });
  console.log("PASS: stale harbor-guild and arena-duel inputs rejected at request and execution; valid retries still require approval; zero holdout reservations.");
} finally {
  process.chdir(cwd);
  await rm(temp, { recursive: true, force: true });
}
