# Harbor Guild & PlaytestForge Balancing Record

![Harbor Guild Before vs. After Balance Record](balance-record-before-after.svg)

> **Status & Decision:** **Keep the Harbor Guild baseline unchanged.** Removing Tide Ledger's bonus draw (`tide_ledger.draw: 1 -> 0`, preserving its `+2 Coin` refund and `3x/turn` limit) passed all **8/8** current `45-55%` checks on the newly reserved `30401-30600` holdout, narrowing Smuggler wins from **719 to 422 of 800 appearances** (`89.875% -> 52.750%`) and compressing the strongest-to-weakest guild spread from **61.25 to 5.625 percentage points**. However, across the four matched 200-seed batches, **three earlier batches missed at least one current 45-55% target**. No live game change or new print edition was issued. All Harbor Guild and Trial Race measurements below come from deterministic simulations, not human play.

Machine-readable aggregate data and redacted live session receipts live in [docs/balance-record.json](balance-record.json). Verify every metric locally from a clean checkout without secrets or network access:

```bash
node scripts/reproduce-balance-record.ts --verify
```

---

## 1. Headline Before vs. After (Matched Holdout `30401-30600`)

On the newly reserved `30401-30600` holdout (`200` seeds x `3` pairings x `2` seat orders = `1,200` matches per arm; `800` appearances per guild; `400` matches per head-to-head matchup; identical seeds, shuffles, seat swaps, and bot assignments on both arms):

| Scope (Matched `30401-30600`) | Baseline (`draw: 1`) | Candidate (`draw: 0`) | Paired Shift (95% CI) | Current Gate (`45-55%`) |
| --- | ---: | ---: | ---: | :---: |
| **Smuggler** (`800` appearances) | **719 / 800** (`89.875%`) | **422 / 800** (`52.750%`) | `-37.13 pp` `[-40.88, -33.50]` | PASS |
| **Merchant** (`800` appearances) | **252 / 800** (`31.500%`) | **401 / 800** (`50.125%`) | `+18.63 pp` `[+15.38, +21.88]` | PASS |
| **Dockwarden** (`800` appearances) | **229 / 800** (`28.625%`) | **377 / 800** (`47.125%`) | `+18.50 pp` `[+15.38, +21.63]` | PASS |
| **Strongest-to-weakest spread** | **61.250 pp** | **5.625 pp** | `-55.625 pp` | Narrowed |
| **Smuggler vs Merchant** (`400` games) | 358 / 400 (`89.50%`) | 209 / 400 (`52.25%`) | `-37.25 pp` `[-43.00, -31.50]` | PASS |
| **Smuggler vs Dockwarden** (`400` games) | 361 / 400 (`90.25%`) | 213 / 400 (`53.25%`) | `-37.00 pp` `[-42.00, -31.75]` | PASS |
| **Merchant vs Dockwarden** (`400` games, control) | 210 / 400 (`52.50%`) | 210 / 400 (`52.50%`) | `0.00 pp` `[0.00, 0.00]` | PASS |
| **Turn-cap stalemates** (`1,200` games/arm) | `0.0%` | `0.0%` | `+0.0 pp` | PASS (`<= 25%`, `<= +8%`) |

- **Exact edit:** `tide_ledger.draw: 1 -> 0` (one integer field on one card; `+2 Coin` refund and `3` triggers/turn remain unchanged; all other 17 cards unchanged).
- **Controlled integration provenance:** In the live `eve` study-tool session (`scripts/check-live-study.ts`), an **automated test driver (not a human) both prescribed the exact candidate edit payload (`tide_ledger.draw: 1 -> 0`) and supplied the approval decision**. This verifies tool routing, digest-bound approval pause, and deterministic holdout evaluation, not the model's independent parameter choice. Unconstrained model selection of `tide_ledger.draw: 1 -> 0` was observed separately in the earlier 50-pair legacy Harbor diagnostic Session 1 (`scripts/diagnose-live-local.ts`). No live game file was edited.
- **Same-seed reproduction:** Deterministic replay of seeds `30401-30600` recovers all six rates bit-for-bit; that replay verifies reproducibility and is **not** a fifth holdout batch.

---

## 2. Policies, Guardrails, Bot Scope, and Methodological Distinctions

To avoid conflating distinct evidence classes, every table in this record enforces six explicit distinctions:

1. **Archived Print Criteria vs. Current Policy Criteria:**
   - **Archived print edition gate (older):** Archetype win rate `42-58%`, head-to-head matchup win rate `36-64%`, stalemate rate `<= 25%`, stalemate increase `<= +8%`. Passing this older gate on seeds `20001-20200` produced the historical artifacts in `shared/sample-exports/` (`harbor-guild-tide-ledger-draw-0.pdf` and `.csv`). Current exporter code blocks generating new PDF/CSV files from archived or incomplete policies (`scripts/check-export-policy-gate.ts`).
   - **Current policy gate:** Every guild **and** every individual matchup must fall within **`45-55%` inclusive, before rounding**, plus the two unchanged stalemate guardrails (`<= 25%` overall, `<= +8%` increase vs. baseline) for **8 checks total**.
2. **Unchanged Patch Guardrails (`PATCH_POLICY_LIMITS`):**
   - At most **2** unique cards and **4** total numeric edits per proposal.
   - Bounded integers only (`cost: [1..5]`, `cargo: [0..4]`, `coinRefund: [0..2]`, `triggersPerTurn: [1..3]`, `comboBonus: [0..3]`, `draw: [0..2]`, `coinGain: [0..4]`, `taxCoin: [0..3]`).
   - No rules-text rewrites, no engine-only fields on action cards, and baseline `from` values must match the current catalog exactly. Out-of-bounds proposals are denied programmatically with `0` prompts and `0` simulations.
3. **Live `eve` Sessions vs. Direct Simulator Tests:**
   - Live `eve` sessions run through the actual `eve` client, tool-calling model, durable approval pause, and digest-bound reservation ledger (approved/denied by an automated test driver).
   - Direct simulator tests (`scripts/reproduce-balance-record.ts`, `scripts/check-harbor-band.ts`, `game/tests/*.test.ts`) invoke the frozen `v1.0.0` deterministic engine directly to reproduce rates, test policy boundaries, or run sensitivity/regression splits.
4. **Freshly Reserved Holdouts vs. Repeats / Archival Rechecks:**
   - The holdout reservation counter is scoped to `(gameId, rulesVersion)` (`scopeDigest: 45de0413...`). Updating Harbor Guild's target from `42-58%` to `45-55%` changed the study digest (`a9cd1bd4...` -> `68c06b11...`) **without** resetting the seed counter, reserving slot `2` (`30401-30600`) after slots `0` (`30001-30200`) and `1` (`30201-30400`).
   - Rechecking earlier batches (`20001-20200`, `30001-30200`, `30201-30400`) under the tighter `45-55%` gate is labeled **Previously seen / Archival recheck**, never fresh data.
5. **Missing Measurements (`null`) vs. Zeros (`0`):**
   - Missing or aborted study rows are encoded as `null` and reported separately from finite values (including `0`). An all-`null` dataset yields `state: "insufficient"`, `sampleCount: 0`, `mean: null`, and refuses to propose an edit.
6. **Bot Scope & Confidence Interval Scope:**
   - Harbor Guild matches use two fixed deterministic heuristic bots: `greedy-tempo` on odd seeds and `engine-first` on even seeds, with side-swapped seat pairs (`Deck A` as P1 and `Deck B` as P1) using identical deck shuffles across baseline and patched arms.
   - All 95% confidence intervals are **seed-paired bootstrap CIs** (`1,000` resamples over paired seed units, never treating correlated seat swaps as independent games). CIs describe sampling uncertainty and do **not** determine gate passage.
   - **Human play caveat:** Simulated bot results screen out numerical breakages under these two heuristic policies. They do **not** prove human fun, strategic depth, or human meta-play balance.

---

## 3. Complete Balancing Experiment Index

Every documented balancing attempt in this repository, grouped by outcome and provenance:

| Category | Experiment / Split | Edit / Proposal | Evidence Source | Freshness | Archived Gate (`42-58%`/`36-64%`) | Current Gate (`45-55%`) | Status / Action |
| --- | --- | --- | --- | --- | :---: | :---: | --- |
| Discovery | Harbor `1-200` (`1,200` games) | None (baseline) | Built-in study dataset | Discovery | FAIL (Smug 89.625%) | FAIL | Diagnosed off-target |
| Discovery | Harbor `1001-1200` (`1,200` games) | None (baseline) | Direct simulator handoff | Discovery | FAIL (Smug 88.500%) | FAIL | Diagnosed off-target |
| Primary `draw: 0` (Batch 1) | Harbor `20001-20200` (`1,200`/arm) | `tide_ledger.draw: 1 -> 0` | Direct simulator archive | Archival recheck | **8/8 passed** | **7/8 passed; gate failed** | Historical PDF/CSV only; blocked under current policy |
| Primary `draw: 0` (Batch 2) | Harbor `30001-30200` (`1,200`/arm) | `tide_ledger.draw: 1 -> 0` | Live `eve` (slot 0, auto driver) | Archival recheck | **8/8 passed** | **7/8 passed; gate failed** | Missed S-M (`43.50%`) on current recheck |
| Primary `draw: 0` (Batch 3) | Harbor `30201-30400` (`1,200`/arm) | `tide_ledger.draw: 1 -> 0` | Live `eve` (slot 1, auto driver) | Archival recheck | **6/8 passed; gate failed** | **3/8 passed; gate failed** | Smug `37.375%`; failed even older gate |
| Primary `draw: 0` (Batch 4) | Harbor `30401-30600` (`1,200`/arm) | `tide_ledger.draw: 1 -> 0` | Live `eve` (slot 2, auto driver) + exact replay | **Fresh holdout** | **8/8 passed** | **8/8 passed** | Baseline kept unchanged due to 3 prior batch fails |
| Extra `draw: 0` splits | Harbor `1001-1200`, `10001-10200`, `10001-10100`, `10001-10050` | `tide_ledger.draw: 1 -> 0` | Direct simulator + 50-pair local diagnostic | Historical / subset | 8/8 passed each | 6/8, 7/8, 8/8*, 8/8* passed | *Subsets of `10001-10200` (`600` & `300`/arm), not independent cohorts |
| Failed candidate | Harbor `10001-10200`, `1001-1200`, `20001-20200` (`1,200`/arm) | `tide_ledger.coinRefund: 2 -> 1` | Direct simulator (insufficient nerf) | Historical splits | **3/8 passed; gate failed** | **3/8 passed; gate failed** | Smug `74.5%-78.6%`; export blocked |
| Failed candidate | Harbor `10001-10100` (`600`/arm) & `10001-10200` (`1,200`/arm) | `tide_ledger.coinRefund: 2 -> 0` | Direct simulator (over-nerf) | Historical / subset | **4/8, 3/8 passed; gate failed** | **3/8 passed; gate failed** | Smug drops to `25.75%` / `23.00%`; export blocked |
| Alternate cap (regression) | Harbor `1001-1200`, `10001-10200`, `10001-10100`, `20001-20200` | `tide_ledger.triggersPerTurn: 3 -> 1` | Direct simulator (alternate only) | Historical / regression | 8/8 passed each | 8/8, **7/8 passed (gate failed)**, 8/8*, 8/8 | Alternate experiment only; never mixed with `draw: 1 -> 0` |
| Guardrail denials | 4 Harbor patch cases + study bounds/digests/abstentions | `cost=0`, `3 cards`, wrong type, stale `from`, `pace=30`, stale digest | `evaluatePatchPolicy`, live S3, `check-study-*` | Programmatic | N/A | N/A | Denied (`0` prompts, `0` simulations) |
| Approval denials | Harbor `cost: 2 -> 3` (S2) + 2 Trial Race `pace: 8 -> 10` runs | Valid in-bounds edits | Live `eve` (auto driver denied) | Per-session | N/A | N/A | Denied (`trial: null`, `0` holdouts reserved) |
| Unmeasured / logs-only | `cinder-run` (`examples/duration-study.json`, 2 live runs), `bastion-skirmish` (`examples/win-loss-logs-only.json`, 1 live run), observed Harbor & Arena | `wave_count: 8 -> 7`; `striker.base_damage: 18 -> 16`; `source: "observed"` | Live `eve` (auto driver) + service checks | Synthetic logs only (not real human data) | N/A | N/A | `hypothesis-only` (`trial: null`, zero holdouts reserved, no causal claim) |
| Portability (duration) | Trial Race `30001-30200` & `30201-30400` (`200` courses/arm) | `pace: 8 -> 10` | Live `eve` (slots 0 & 1, auto driver) | Fresh holdouts | N/A (`50-54 s` target) | **PASS** (`51.99 s`, `52.02 s`) | Duration objective preserved separately; zero live writes |
| Portability (win/loss) | **Arena Duel** `30001-30200` (`400` duels/arm; 200 initiative-swapped seeds) | `vanguard.strike_damage: 12 -> 10` | Live `eve` (slot 0, auto driver) | **Fresh holdout** | N/A (`45-55%` target) | **PASS** (`86.75% -> 48.75%`) | Non-card 1v1 combat adapter; zero live writes |
| Portability (sensitivity) | **Arena Duel** service tests (`30201-30400`, `30401-30600`, `400` duels/arm) | `strike_damage 12->11`, `12->9`; `armor 2->1` | Direct service/simulator tests (not live `eve`) | Service checks | N/A (`45-55%` target) | **FAIL** (`73.25%`, `22.00%`, `76.00%`) | Distinguishes passing edit from insufficient / over-nerf edits |

---

## 4. All Measured Guild and Matchup Before/After Results

In every matchup column below, the reported win rate belongs to the **first guild listed** (`Smuggler vs Merchant` = Smuggler win rate; `Smuggler vs Dockwarden` = Smuggler win rate; `Merchant vs Dockwarden` = Merchant win rate). Stalemate rate was **0.0%** across every Harbor Guild arm below (`stalemate_cap` and `stalemate_increase` passed in all runs).

### 4.1 Baseline Discovery Cohorts (Unpatched Harbor Guild `v1.0.0`)

| Cohort (Seeds) | Matches | Spread (pp) | Smuggler WR (95% CI) | Merchant WR (95% CI) | Dockwarden WR (95% CI) | S-M (`400`) | S-D (`400`) | M-D (`400`) |
| --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: |
| Primary Study (`1-200`) | 1,200 | **60.750** | 717/800 · **89.625%** `[86.88, 92.13]` | 252/800 · 31.500% `[27.88, 35.38]` | 231/800 · 28.875% `[25.37, 32.50]` | 88.75% (355) | 90.50% (362) | 51.75% (207) |
| Legacy Exploration (`1001-1200`) | 1,200 | **58.000** | 708/800 · **88.500%** `[86.00, 91.13]` | 248/800 · 31.000% `[27.13, 35.00]` | 244/800 · 30.500% `[26.88, 34.25]` | 88.00% (352) | 89.00% (356) | 50.00% (200) |

### 4.2 Primary Candidate `tide_ledger.draw: 1 -> 0` Across All Four Matched Batches

All four batches below evaluate `1,200` simulated matches per arm (`800` appearances/guild, `400` matches/matchup, `200` paired seeds).

#### Guild Win Rates (Before -> After, `800` Appearances per Guild per Arm)

| Seeds | Provenance | Smuggler (Base -> Patch, 95% Patch CI) | Merchant (Base -> Patch, 95% Patch CI) | Dockwarden (Base -> Patch, 95% Patch CI) | Spread (pp) | Archived Gate | Current Gate (`45-55%`) |
| --- | --- | --- | --- | --- | ---: | :---: | :---: |
| `20001-20200` | Archived print recheck | 721->377 · 90.125% -> **47.125%** `[42.88, 51.38]` | 240->423 · 30.000% -> **52.875%** `[48.75, 57.00]` | 239->400 · 29.875% -> **50.000%** `[46.13, 53.87]` | 60.25 -> 5.75 | 8/8 passed | **7/8 passed; gate failed** |
| `30001-30200` | Live `eve` slot 0 recheck | 703->371 · 87.875% -> **46.375%** `[42.25, 50.63]` | 271->440 · 33.875% -> **55.000%** `[50.88, 58.75]` | 226->389 · 28.250% -> **48.625%** `[44.63, 52.25]` | 59.625 -> 8.625 | 8/8 passed | **7/8 passed; gate failed** |
| `30201-30400` | Live `eve` slot 1 recheck | 698->299 · 87.250% -> **37.375%** `[33.63, 41.13]` | 250->451 · 31.250% -> **56.375%** `[52.25, 60.50]` | 252->450 · 31.500% -> **56.250%** `[52.63, 60.12]` | 56.00 -> 19.00 | **6/8 passed; gate failed** | **3/8 passed; gate failed** |
| `30401-30600` | **Fresh `eve` holdout (slot 2)** | **719->422** · 89.875% -> **52.750%** `[48.88, 56.50]` | **252->401** · 31.500% -> **50.125%** `[46.13, 53.87]` | **229->377** · 28.625% -> **47.125%** `[43.38, 51.00]` | **61.25 -> 5.625** | 8/8 passed | **8/8 passed** |

#### Head-to-Head Matchups (Before -> After, `400` Games per Matchup per Arm)

| Seeds | Smuggler vs Merchant (Base -> Patch, Paired Δ 95% CI) | Smuggler vs Dockwarden (Base -> Patch, Paired Δ 95% CI) | Merchant vs Dockwarden (Control, Δ = 0) | Median Turn (S-M / S-D / M-D) | Failed Current Checks |
| --- | --- | --- | --- | :---: | --- |
| `20001-20200` | 356->173 · 89.00% -> **43.25%** (`-45.75 pp` `[-51.50, -40.25]`) | 365->204 · 91.25% -> **51.00%** (`-40.25 pp` `[-45.75, -35.00]`) | 196->196 · **49.00%** -> **49.00%** | 2->4 / 3->4 / 4->4 | `smuggler_vs_merchant` |
| `30001-30200` | 343->174 · 85.75% -> **43.50%** (`-42.25 pp` `[-47.75, -36.50]`) | 360->197 · 90.00% -> **49.25%** (`-40.75 pp` `[-46.25, -35.75]`) | 214->214 · **53.50%** -> **53.50%** | 3->4 / 3->4 / 4->4 | `smuggler_vs_merchant` |
| `30201-30400` | 344->143 · 86.00% -> **35.75%** (`-50.25 pp` `[-55.50, -45.00]`) | 354->156 · 88.50% -> **39.00%** (`-49.50 pp` `[-55.00, -44.25]`) | 194->194 · **48.50%** -> **48.50%** | 3->4 / 3->4 / 4->4 | 5 failed (3/8 passed): Smug, Merch, Dock, S-M, S-D |
| `30401-30600` | 358->209 · 89.50% -> **52.25%** (`-37.25 pp` `[-43.00, -31.50]`) | 361->213 · 90.25% -> **53.25%** (`-37.00 pp` `[-42.00, -31.75]`) | 210->210 · **52.50%** -> **52.50%** | 3->4 / 3->4 / 4->4 | **None (8/8 passed)** |

### 4.3 Additional Historical and Diagnostic Splits of `tide_ledger.draw: 1 -> 0`

These earlier engine-handoff splits and diagnostic subsets are kept separate from the four matched study batches above (note that `10001-10100` and `10001-10050` are subsets of `10001-10200`, not independent cohorts):

| Split (Seeds, Matches/Arm) | Guilds After (Base -> Patch: S / M / D) | Matchups After (Base -> Patch: S-M / S-D / M-D) | Spread (pp) | Archived Gate | Current Gate (`45-55%`) |
| --- | --- | --- | ---: | :---: | :---: |
| Exploration (`1001-1200`, 1,200) | 88.50->44.50% / 31.00->54.50% / 30.50->51.00% | 88.00->41.00% / 89.00->48.00% / 50.00->50.00% | 58.00 -> 10.00 | 8/8 passed | **6/8 passed; gate failed** (Smug, S-M) |
| Validation (`10001-10200`, 1,200) | 87.25->46.25% / 33.38->54.50% / 29.38->49.25% | 86.00->43.75% / 88.50->48.75% / 52.75->52.75% | 57.875 -> 8.25 | 8/8 passed | **7/8 passed; gate failed** (S-M `43.75%`) |
| Validation-100 subset (`10001-10100`, 600) | 89.25->50.75% / 33.00->52.75% / 27.75->46.50% | 88.50->49.00% / 90.00->52.50% / 54.50->54.50% | 61.50 -> 6.25 | 8/8 passed | 8/8 passed (subset only) |
| Local diagnostic subset (`10001-10050`, 300) | 91.50->52.00% / 30.50->50.50% / 28.00->47.50% | 91.00->51.00% / 92.00->53.00% / 52.00->52.00% | 63.50 -> 4.50 | 8/8 passed | 8/8 passed (diagnostic subset) |

### 4.4 Failed Candidates (Valid In-Bounds Edits; Gate Failed, Export Blocked)

Both candidates below passed the numeric patch guardrails (`PATCH_POLICY_LIMITS`), executed full paired simulations, and **failed validation** under both the archived and current gates, keeping print-and-play export blocked:

| Candidate Edit & Split (Matches/Arm) | Smuggler (Base -> Patch, 95% Patch CI) | Merchant (Base -> Patch) | Dockwarden (Base -> Patch) | Matchups After (S-M / S-D / M-D) | Spread (pp) | Archived / Current Gate |
| --- | --- | --- | --- | --- | ---: | :---: |
| **`coinRefund: 2 -> 1`** (`10001-10200`, 1,200) | 698->612 · 87.25% -> **76.50%** `[72.75, 79.88]` | 33.38% -> **41.25%** | 29.38% -> **32.25%** | **70.25%** / **82.75%** / 52.75% | 57.875 -> 44.25 | **3/8 passed; gate failed** (both) |
| **`coinRefund: 2 -> 1`** (`1001-1200`, 1,200) | 708->596 · 88.50% -> **74.50%** `[71.00, 78.13]` | 31.00% -> **40.00%** | 30.50% -> **35.50%** | **70.00%** / **79.00%** / 50.00% | 58.00 -> 39.00 | **3/8 passed; gate failed** (both) |
| **`coinRefund: 2 -> 1`** (`20001-20200`, 1,200) | 721->629 · 90.13% -> **78.63%** `[75.00, 81.88]` | 30.00% -> **38.38%** | 29.88% -> **33.00%** | **72.25%** / **85.00%** / 49.00% | 60.25 -> 45.625 | **3/8 passed; gate failed** (both) |
| **`coinRefund: 2 -> 0`** (`10001-10100`, 600, test split) | 357->103 · 89.25% -> **25.75%** `[21.00, 30.75]` | 33.00% -> **67.25%** | 27.75% -> **57.00%** | **20.00%** / **31.50%** / 54.50% | 61.50 -> 41.50 | **4/8 archived, 3/8 current passed; gate failed** |
| **`coinRefund: 2 -> 0`** (`10001-10200`, 1,200, full split) | 698->184 · 87.25% -> **23.00%** `[19.63, 26.38]` | 33.38% -> **68.13%** | 29.38% -> **58.88%** | **16.50%** / **29.50%** / 52.75% | 57.875 -> 45.125 | **3/8 passed; gate failed** (both) |

**Why both refund edits failed:** Keeping `Tide Ledger`'s bonus draw while cutting refund `2 -> 1` still lets Smuggler cycle its deck and chain combos (median win turn stays `3 -> 3`; Smuggler wins `76.50%`). Removing the refund completely (`2 -> 0`) breaks Smuggler's coin economy and over-nerfs it to `23.00%`.

### 4.5 Alternate Cap Regression & Sensitivity Tests (`tide_ledger.triggersPerTurn: 3 -> 1`)

> **ALTERNATE / REGRESSION ONLY:** This single-number cap edit is preserved strictly as a separate sensitivity/regression experiment (`game/tests/simulate.test.ts`). Its metrics and artifacts are **never** combined with `tide_ledger.draw: 1 -> 0`.

| Split (Seeds, Matches/Arm) | Smuggler (Base -> Patch, 95% Patch CI) | Merchant (Base -> Patch) | Dockwarden (Base -> Patch) | Matchups After (S-M / S-D / M-D) | Spread (pp) | Archived Gate | Current Gate (`45-55%`) |
| --- | --- | --- | --- | --- | ---: | :---: | :---: |
| Exploration (`1001-1200`, 1,200) | 708->386 · 88.50% -> **48.25%** `[44.50, 52.38]` | 31.00% -> 52.38% | 30.50% -> 49.38% | 45.25% / 51.25% / 50.00% | 58.00 -> 4.125 | 8/8 passed | 8/8 passed |
| Validation (`10001-10200`, 1,200) | 698->385 · 87.25% -> **48.13%** `[44.00, 52.00]` | 33.38% -> 54.00% | 29.38% -> 47.88% | **44.75%** / 51.50% / 52.75% | 57.875 -> 6.125 | 8/8 passed | **7/8 passed; gate failed** (S-M `44.75%`) |
| Validation-100 (`10001-10100`, 600) | 357->209 · 89.25% -> **52.25%** `[46.75, 57.00]` | 33.00% -> 52.00% | 27.75% -> 45.75% | 50.50% / 54.00% / 54.50% | 61.50 -> 6.50 | 8/8 passed | 8/8 passed (subset only) |
| Retune (`20001-20200`, 1,200) | 721->413 · 90.13% -> **51.63%** `[47.75, 55.75]` | 30.00% -> 49.88% | 29.88% -> 48.50% | 49.25% / 54.00% / 49.00% | 60.25 -> 3.125 | 8/8 passed | 8/8 passed |

---

## 5. Denied, Rejected, and Unmeasured Proposals

### 5.1 Programmatic Guardrail Denials (`0` Prompts, `0` Simulations)

| Case | Proposal | Exact Violation / Guardrail | Verified By |
| --- | --- | --- | --- |
| Multi-card out-of-bounds rewrite | `tide_ledger.cost: 2->0`, `bribe_dockmaster.cargo: 1->5`, `night_skiff.cost: 2->1` | `cost=0` outside `[1..5]`, `cargo=5` outside `[0..4]`, 3 cards > max 2 | `recorded-replay.json`, `scripts/reproduce-balance-record.ts` |
| Zero-cost Tide Ledger | `tide_ledger.cost: 2 -> 0` | `cost=0` outside `[1..5]` (0 human prompts in live `eve` S3) | `scripts/diagnose-live-local.ts`, `game/tests/patch.test.ts` |
| Wrong card type field | `night_skiff.coinRefund: 0 -> 1` | `coinRefund` is engine-only; `night_skiff` is an action | `game/tests/patch.test.ts`, `scripts/reproduce-balance-record.ts` |
| Stale `from` baseline | `tide_ledger.triggersPerTurn: 2 -> 1` | Catalog baseline is `3`, not `2` | `game/tests/patch.test.ts`, `scripts/reproduce-balance-record.ts` |
| Out-of-bounds study tunable | `trial-race` `pace: 8 -> 30`; `arena-duel` `vanguard.strike_damage: 12 -> 20` | `30` outside `[6..14]`; `20` outside `[8..14]` | `scripts/check-study-workflow.ts`, `scripts/reproduce-balance-record.ts` |
| Stale / cross-game digest & `scopeLabel` | Old digest `a9cd1bd4...`, `rules 0.9.0`, or Harbor digest sent to `arena-duel` | Rejected at both `approval.request` and `execute`; `0` holdouts reserved | `scripts/check-study-approval.mjs`, `scripts/check-study-workflow.ts` |
| On-target & insufficient studies | Mean already `52 s` in `[50, 54] s`; or `200/200` rows `null` | `summarize` returns `"on-target"` or `"insufficient"` (`mean: null`); `checkEdit` throws | `scripts/check-study-workflow.ts`, `scripts/reproduce-balance-record.ts` |
| Historical / missing export policy | Attempt to generate new PDF/CSV from archived `42-58%` or incomplete policy | `ExportGateBlockedError`; archived bytes stay read-only and unmodified | `scripts/check-export-policy-gate.ts` |

### 5.2 Explicit Approval Denials (Paused for Approval, Denied, `0` Simulations)

- **Harbor Guild cost increase (`tide_ledger.cost: 2 -> 3`):** In live diagnostic Session 2 (`scripts/diagnose-live-local.ts`), `propose_patch` paused for approval and the automated test driver chose **Deny** (`0` validation runs executed).
- **Trial Race denied sessions (2 live runs):** In both the baseline and enriched live `eve` sessions (`pace: 8 -> 10`), the automated test driver responded **Deny**. Both settled with `state: "denied"`, `trial: null`, and zero holdout reservations, confirming that an approval in one session never carries over to another session.

### 5.3 Unmeasured / Hypothesis-Only Proposals (No Trusted Simulator)

- **Imported synthetic duration logs (`examples/duration-study.json`, `cinder-run` `v0.1.0`, digest `adcf7185...`):**
  - Dataset contains **15 total rows**: **12** finite observations in target group `standard` (`mean = 238 s` vs. target `[180, 210] s`), **1 missing (`null`) observation** in `standard` (counted separately, never converted to `0`), and **2** rows in an uninspected `blitz` group (`124 s`, `128 s`).
  - Two live `eve` sessions approved `wave_count: 8 -> 7` (automated test driver). Because `cinder-run` is not a registered trusted simulator, `evaluateTrusted` returns `null`, `outcome.state` is **`"hypothesis-only"`**, `trial` is `null`, zero holdouts are reserved, and no causal claim is made.
- **Imported synthetic win/loss logs (`examples/win-loss-logs-only.json`, `bastion-skirmish` `v0.4.0`, digest `c8315d17...`, marked `source: "observed"`):**
  - Synthetic logs-only example (**not real human playtest data**; marked `source: "observed"` specifically to exercise historical-only behavior). Contains **27 total rows**: **24** finite `striker` win/loss outcomes (**18/24 = 75.00%** wins vs. target `[45%, 55%]`), **1 missing (`null`) row** in `striker` (counted separately from `0`), and **2** rows in `warden`.
  - A live local `eve` session approved `striker.base_damage: 18 -> 16` (automated test driver). Because no trusted simulator is registered for `bastion-skirmish`, `evaluateTrusted` returns `null`, `outcome.state` is **`"hypothesis-only"`**, `trial` is `null`, zero holdouts are reserved, and no causal fix is claimed.
- **Observed-source Harbor & Arena checks (`data.source: "observed"`):** Verified in `scripts/check-study-workflow.ts` and `scripts/reproduce-balance-record.ts`: marking either `harbor-guild` or `arena-duel` data as `"observed"` disables the trusted simulator (`evaluateTrusted === null`) and records **`"hypothesis-only"`** only.

---

## 6. Portability and Limits of Win/Loss Abstraction

Win/loss from a named side's perspective is a portable reporting language across genres, independent of cards, decks, coins, or Harbor Guild's engine. A designer defines a rules version, target side, win/loss metric, numeric tunables, bounds, and target range, and the same `eve` tools (`inspect_study`, `trial_study_edit`) inspect deviations, check sample sufficiency, distinguish `null` missing rows from `0`, and gate a scoped proposal for approval.

**Critical limits:**
1. **No universal simulator exists for arbitrary games:** Matched causal reruns run only when a deterministic simulator is explicitly registered in local source (`agent/lib/study-adapters.ts`). Uploaded JSON files never execute arbitrary code.
2. **Importing win/loss logs alone stays `hypothesis-only`:** As proven by `bastion-skirmish` (`examples/win-loss-logs-only.json`), supplying historical win/loss rows — even marked `source: "observed"` — produces `trial: null` and records a hypothesis rather than a measured fix.
3. **Simulated models are not human playtests:** Both Harbor Guild and Arena Duel measure deterministic simulated models under fixed rules and automated test-driver approvals, not human player data.

### 6.1 Verified Non-Card Win/Loss Portability (`arena-duel`, Zero Cards/Decks/Economy)

`arena-duel` (`rulesVersion: "1.0.0"`, study digest `19aa1fd5...`) is a local source-registered deterministic 1v1 tactical skirmish (`vanguard` 60 HP, baseline `strike_damage = 12`, `armor = 2` vs. `ranger` 54 HP, fixed volley 11 + 25% precision crit +4, armor 1) with symmetric initiative-swapped matched worlds (`200` seeds = `400` duels per arm) and per-round coupled RNG. Holdout reservations are isolated by `sha256(["arena-duel", "1.0.0"])`.

- **Baseline discovery (`seeds 1-200`, `400` duels, `800` rows, `0` missing):** Vanguard **358/400 (89.50%)**, `off-target` vs. `[45%, 55%]`.

| Evidence Class | Seeds (`400` duels/arm) | Edit | Vanguard Before -> After | Ranger After | Target (`45-55%`) | Provenance / Notes |
| --- | --- | --- | --- | ---: | :---: | --- |
| **Live `eve` session** (slot 0, auto driver) | `30001-30200` (fresh) | `vanguard.strike_damage: 12 -> 10` | **347/400 (86.75%) -> 195/400 (48.75%)** (`-38.00 pp`) | **51.25%** (`205/400`) | **PASS (`validated`)** | Local `eve` + `qwen3-4b-instruct`; driver prescribed edit payload and supplied approval; `liveWritePerformed: false` |
| Direct service sensitivity test | `30201-30400` | `vanguard.strike_damage: 12 -> 11` | `359/400 (89.75%) -> 293/400 (73.25%)` | `26.75%` | **FAIL** | Insufficient nerf (direct service/simulator test, not a live `eve` session) |
| Direct service sensitivity test | `30401-30600` | `vanguard.strike_damage: 12 -> 9` | `357/400 (89.25%) -> 88/400 (22.00%)` | `78.00%` | **FAIL** | Over-nerf (direct service/simulator test, not a live `eve` session) |
| Direct service sensitivity test | `30401-30600` | `vanguard.armor: 2 -> 1` | `357/400 (89.25%) -> 304/400 (76.00%)` | `24.00%` | **FAIL** | Secondary tunable insufficient (direct service/simulator test, not a live `eve` session) |

### 6.2 Synthetic Logs-Only Non-Card Win/Loss Contrast (`bastion-skirmish`)

- **File:** `examples/win-loss-logs-only.json` (`bastion-skirmish` `v0.4.0`, digest `c8315d17...`, marked `source: "observed"`; synthetic test fixture, **not real human playtest data**).
- **Discovery summary:** `18/24` finite `striker` wins (**`75.00%`**), `1` `null` missing row in `striker`, `2` `warden` rows (`27` total rows).
- **Live `eve` outcome (auto driver approved `striker.base_damage: 18 -> 16`):** `state: "hypothesis-only"`, `trial: null`, zero holdouts reserved, explicit warning that historical logs do not measure the effect of an untried edit.

### 6.3 Separate Non-Win/Loss Objective Preserved (`trial-race`)

- Target: mean finish time `50-54 s` across `~520 m` deterministic tracks (baseline `pace = 8` measures `65.002 s` on discovery seeds `1-200`, `200` courses, `0` missing).
- Live `eve` holdout slot 0 (`30001-30200`, `200` matched courses/arm): `pace: 8 -> 10` moved mean duration **`64.986 s -> 51.989 s`** (passed `[50, 54] s`).
- Live `eve` holdout slot 1 (`30201-30400`, `200` matched courses/arm): `pace: 8 -> 10` moved mean duration **`65.022 s -> 52.018 s`** (passed `[50, 54] s`).
- Trial Race's finish-time objective is preserved separately from win/loss studies; no live game files were modified.

---

## 7. Documented Provenance, Redacted Live Receipts, and Checksums

Local development session logs and `.playtestforge-data/holdouts/` are gitignored and do not travel with the public source archive. To keep verification boundaries explicit:

- **Recomputed live by `scripts/reproduce-balance-record.ts --verify`:** Frozen Harbor Guild core SHA-256, archived PDF/CSV SHA-256s, all Harbor Guild cohorts/candidates/denials, Trial Race holdouts, Arena Duel holdout + 3 direct service sensitivity checks, `cinder-run` & `bastion-skirmish` fixture summaries, study digests, holdout `scopeDigest`s, numeric cross-checks against the receipt table below (**exact** for Harbor Guild, Arena Duel, Cinder Run, and Bastion Skirmish; within **`1e-5` seconds** for 6-decimal rounded Trial Race receipts), and Markdown table cell & hygiene assertions on `README.md` and `docs/balance-record.md`.
- **Frozen local loopback provenance (not re-executable without a local model server):** Redacted session ID prefixes, approval receipt digests, driver/decision records, denied-session receipts, the earlier 3-session legacy diagnostic summary, and holdout reservation UTC timestamps transcribed from local loopback runs (local open-weights model on `127.0.0.1`; zero cloud charges, zero secrets, zero human approvals claimed).
- **Controlled integration payloads vs. unconstrained model choices:** In all 11 live `eve` study-tool sessions (`scripts/check-live-study.ts`), the automated test driver **both prescribed the exact candidate edit payload and supplied the approve/deny decision** (testing tool routing, digest-bound approval pause, and deterministic evaluation — not the model's independent parameter choice). Unconstrained model selection of a single-number edit was observed separately in the earlier 50-pair legacy Harbor diagnostic Session 1 (`scripts/diagnose-live-local.ts`, where the model selected `tide_ledger.draw: 1 -> 0` unforced) and in a separate local browser-assisted Trial Race check (`pace: 8 -> 10`).

### 7.1 Redacted Live `eve` Session Receipts (Frozen Local Provenance + Recomputed Numeric Cross-Checks)

| Receipt ID | Game (`rules`) | Session (Redacted) | Payload & Decision (Auto Driver) | Study Digest (prefix) | Holdout Seeds (Slot) | Edit | Outcome (Before -> After; Arm Denominator) | Recheck Current Gate |
| --- | --- | --- | --- | --- | --- | --- | --- | :---: |
| `live-harbor-current-policy-30401-30600` | `harbor-guild` (`1.0.0`) | `session_01M9EEGN...` | Driver-prescribed · Approve | `68c06b11` | `30401-30600` (slot 2) | `tide_ledger.draw: 1->0` | `validated` (`89.875% -> 52.750%`; `1,200` matches / `800` Smuggler/arm) | **8/8 passed** |
| `live-harbor-older-gate-30001-30200` | `harbor-guild` (`1.0.0`) | `session_01M9ECYT...` | Driver-prescribed · Approve | `a9cd1bd4` | `30001-30200` (slot 0) | `tide_ledger.draw: 1->0` | `validated` under older gate (`87.875% -> 46.375%`; `1,200` / `800`/arm) | **7/8 passed; gate failed** |
| `live-harbor-older-gate-30201-30400` | `harbor-guild` (`1.0.0`) | `session_01M9EDBX...` | Driver-prescribed · Approve | `a9cd1bd4` | `30201-30400` (slot 1) | `tide_ledger.draw: 1->0` | `failed` (`87.250% -> 37.375%`; `1,200` / `800`/arm) | **3/8 passed; gate failed** |
| `live-race-30001-30200` | `trial-race` (`baseline`) | `session_01M9ECTA...` | Driver-prescribed · Approve | `735240e5` | `30001-30200` (slot 0) | `pace: 8->10` | `validated` (`64.986 s -> 51.989 s`; `200` courses/arm) | PASS (`50-54 s`) |
| `live-race-30201-30400` | `trial-race` (`baseline`) | `session_01M9EDHW...` | Driver-prescribed · Approve | `735240e5` | `30201-30400` (slot 1) | `pace: 8->10` | `validated` (`65.022 s -> 52.018 s`; `200` courses/arm) | PASS (`50-54 s`) |
| `live-race-denied-1` | `trial-race` (`baseline`) | `session_01M9ED1S...` | Driver-prescribed · Deny | `735240e5` | None | `pace: 8->10` | `denied` (`trial: null`) | N/A |
| `live-race-denied-2` | `trial-race` (`baseline`) | `session_01M9EDMJ...` | Driver-prescribed · Deny | `735240e5` | None | `pace: 8->10` | `denied` (`trial: null`) | N/A |
| `live-import-cinder-run-1` | `cinder-run` (`0.1.0`) | `session_01M9ED3D...` | Driver-prescribed · Approve | `adcf7185` | None | `wave_count: 8->7` | `hypothesis-only` (`238 s`, `12` finite, `1 null`, `trial: null`) | N/A |
| `live-import-cinder-run-2` | `cinder-run` (`0.1.0`) | `session_01M9EDPF...` | Driver-prescribed · Approve | `adcf7185` | None | `wave_count: 8->7` | `hypothesis-only` (`238 s`, `12` finite, `1 null`, `trial: null`) | N/A |
| `live-legacy-diagnostic-3-sessions` | `harbor-guild` (`1.0.0`) | 3 loopback sessions | Model-chosen S1 · Driver decision | Legacy tools | `10001-10050` (50 pairs) | S1 `draw: 1->0` (unconstrained); S2 `cost: 2->3` denied; S3 `cost: 2->0` auto-denied | Local 50-pair diagnostic (`300` matches / `200` Smuggler/arm; not a 200-pair benchmark) | Diagnostic only |
| `live-arena-duel-30001-30200` | `arena-duel` (`1.0.0`) | `session_01M9EGAC...` | Driver-prescribed · Approve | `19aa1fd5` | `30001-30200` (slot 0) | `vanguard.strike_damage: 12->10` | `validated` (`86.75% -> 48.75%`; `400` duels/arm; zero live writes) | **PASS (`45-55%`)** |
| `live-import-bastion-skirmish-logs` | `bastion-skirmish` (`0.4.0`) | `session_01M9EGGK...` | Driver-prescribed · Approve | `c8315d17` | None | `striker.base_damage: 18->16` | `hypothesis-only` (`18/24 = 75.00%`, `1 null`, `trial: null`; synthetic `observed` fixture) | N/A |

### 7.2 Recorded Holdout Reservation Ledgers (All 3 Isolated Scopes; Frozen Local Timestamps)

Every recorded holdout reservation in local `.playtestforge-data/holdouts/` (6 slots across 3 isolated `(gameId, rulesVersion)` scopes; scope digests and current study digests are verified by `scripts/reproduce-balance-record.ts --verify`):

| Scope (`gameId` · `rulesVersion`) | Scope Digest (prefix) | Slot | Study Digest (prefix) | Policy at Reservation | Reserved Seeds | Reserved At (UTC) |
| --- | --- | ---: | --- | --- | --- | --- |
| `harbor-guild` · `1.0.0` | `45de04138921` | 0 | `a9cd1bd4` | Archived `42-58%` guild / `36-64%` matchup | `30001-30200` | `2026-12-09T21:58:03.567Z` |
| `harbor-guild` · `1.0.0` | `45de04138921` | 1 | `a9cd1bd4` | Archived `42-58%` guild / `36-64%` matchup | `30201-30400` | `2026-12-09T22:07:07.521Z` |
| `harbor-guild` · `1.0.0` | `45de04138921` | 2 | `68c06b11` | Current `45-55%` all guilds and matchups | `30401-30600` | `2026-12-09T22:26:57.002Z` |
| `trial-race` · `baseline` | `195d261da69e` | 0 | `735240e5` | Duration target `50-54 s` | `30001-30200` | `2026-12-09T21:56:12.087Z` |
| `trial-race` · `baseline` | `195d261da69e` | 1 | `735240e5` | Duration target `50-54 s` | `30201-30400` | `2026-12-09T22:08:24.974Z` |
| `arena-duel` · `1.0.0` | `5bdd3c5688da` | 0 | `19aa1fd5` | Non-card win rate `45-55%` both sides | `30001-30200` | `2026-12-09T22:58:19.735Z` |

### 7.3 Frozen Core & Archived Sample Export Checksums (SHA-256)

- **Combined Harbor Guild `v1.0.0` core (`game/cards.json`, `engine.ts`, `bots.ts`, `simulate.ts`, `patch.ts`, `catalog.ts`, `rng.ts`):**
  `68f0b747536ed4e6e3745e4dd521ef521ada1153bf7f87c2af5a996f772222b9`
- **Archived print PDF (`shared/sample-exports/harbor-guild-tide-ledger-draw-0.pdf`, historical `20001-20200` 42-58% edition):**
  `093dbfaa249700355ad3b5c0377147c424e1c7d7b27e3878588d9afd98324b1e`
- **Archived validation CSV (`shared/sample-exports/harbor-guild-tide-ledger-draw-0.csv`, historical `20001-20200` 42-58% edition):**
  `c842cb29141b1251926810ba4b073572f287cf3f9b06b8935bf2e50bf17a1458`

---

## 8. Clean-Room Reproduction Commands (No Secrets, Non-Destructive)

Run these commands from a fresh checkout after `mise install && npm ci`. None of them require API keys, a local LLM server, network access, or Shared File Space files, and none modify `.playtestforge-data/`, `.playtestforge-artifacts/`, `game/`, or `shared/`:

```bash
# 1. Recompute all 19 Harbor splits, 4 programmatic denials, Trial Race holdouts,
#    Arena Duel live holdout + 3 service sensitivity checks, Cinder Run & Bastion Skirmish
#    log-only imports, and verify docs/balance-record.json + SVG bit-for-bit
node scripts/reproduce-balance-record.ts --verify

# 2. Run the Harbor Guild deterministic engine, patch, play-adapter, and export tests (12 tests)
node --test game/tests/*.test.ts

# 3. Verify the 45-55% policy boundary checks and rechecks of 20001, 30001, 30201
node scripts/check-harbor-band.ts

# 4. Verify isolated study workflow, non-overlapping holdouts, and guardrails (uses a temp dir)
node scripts/check-study-workflow.ts

# 5. Verify stale digest / scopeLabel rejection at approval.request and execute (uses a temp dir)
node scripts/check-study-approval.mjs

# 6. Verify archived export policy gate blocks new exports without modifying archived bytes (tsx for .tsx import)
./node_modules/.bin/tsx scripts/check-export-policy-gate.ts
```
