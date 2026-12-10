# PlaytestForge

**PlaytestForge** is a local game auto-balancer built on `eve`. A designer supplies match data, a target, and the numbers `eve` may tune. `eve` measures the gap and asks approval before testing a change on freshly reserved holdout seeds. Without a trusted simulator it reports a hypothesis, not a fix.

![Harbor Guild opening hand: Tide Ledger and four other cards face Captain Rook across the harbor](docs/images/harbor-table.jpg)

**Harbor Guild** is our original playable pirate card game. The first captain to deliver 12 cargo wins. One card, Tide Ledger, refunded coins **and** drew a card when the Smuggler played Contraband. Was the money the problem, or was it the extra card? We built the game and the lab together so you can play that opening, inspect the replay, and test both explanations.

**[Watch or download the 78-second film (1080p)](docs/demo/playtestforge-demo-1080p.mp4)** · [Smaller 720p film](showcase/public/demo/playtestforge-demo-web.mp4) · [English captions](showcase/public/demo/playtestforge-captions.vtt) · [Run a study](docs/game-studies.md)

## How we built it

1. **Play and replay the same rules.** The [table adapter](game/play-adapter.ts) and [simulator](game/simulate.ts) use the same game rules. Replaying a recorded seed makes the change tangible: after the same two plays, the original hand held five cards; with the bonus draw removed, it held four. The +2 Coin refund stayed.
2. **Give eve a narrow decision.** A [study profile](shared/balance-study.ts) declares the outcome, target and legal knobs. The [inspection tool](agent/tools/inspect_study.ts) reads that evidence. The [trial tool](agent/tools/trial_study_edit.ts) pauses for approval of one exact edit on one game version and dataset. In the original Harbor investigation the model chose the draw change. In the later controlled runs a test driver supplied the edit and approval to exercise that path.
3. **Compare like with like.** The [study service](agent/lib/study-service.ts) reserves unused seeds. For Harbor, it tests both rulesets against the same bots and shuffles, with seats swapped. On one fresh batch the Smuggler went from 89.9% to 52.8% wins; three other batches still missed a target. **We kept the baseline.** These are simulated outcomes, not a claim about human play.
4. **Change the game, not the approval workflow.** A [registered evaluator](agent/lib/study-adapters.ts) can instead test damage in **Arena Duel** or finishing time in **Trial Race**. If you import logs without an evaluator, eve can suggest what to test, but it cannot report a measured improvement.

- **Root app:** local playable table and designer lab (`/`), plus a distraction-free table view at `/table`.
- **`showcase/`:** standalone view-only static showcase exported to `showcase/out/`.

> **Security boundary:** Never deploy the root app and never expose local model inference beyond loopback (`127.0.0.1`).

---

## Balancing Record: Before vs. After

![Harbor Guild Before vs. After Balance Record](docs/balance-record-before-after.svg)

> **Decision: Keep the Harbor Guild baseline unchanged.** Removing Tide Ledger's bonus draw (`tide_ledger.draw: 1 -> 0`, keeping its `+2 Coin` refund and `3x/turn` cap) passed all **8/8** current `45-55%` checks on the newly reserved `30401-30600` holdout, dropping Smuggler wins from **719 to 422 of 800 appearances** (`89.875% -> 52.750%`) and shrinking guild spread from **61.25 to 5.625 percentage points**. Because **three earlier matched 200-seed batches missed at least one current `45-55%` check**, no live baseline file was modified and no new print edition was exported.

Read the [full balancing case study](docs/balance-record.md) or inspect the [dataset and redacted session receipts](docs/balance-record.json).

### Headline Matched Holdout (`30401-30600`, `1,200` Matches/Arm)

Matched side-swapped simulation (`200` seeds x `3` pairings x `2` seat orders = `1,200` games per arm; `800` appearances per guild; `400` games per matchup; identical seeds, shuffles, and heuristic bot assignments on both arms). In the 11 controlled live `eve` study-tool sessions (`scripts/check-live-study.ts`), an automated test driver (not a human) both prescribed the exact candidate edit payload and supplied the approve/deny decision.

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

### Replication Across All Four Matched `draw: 1 -> 0` Batches

The **archived print edition gate** allowed `42-58%` per guild and `36-64%` per matchup. The **current policy gate** tightens every guild and every individual matchup to **`45-55%` inclusive (unrounded)**, plus both stalemate guardrails (`8` checks total). Rechecking earlier batches under the stricter current gate is shown separately from fresh holdouts:

| Matched Batch (`1,200`/arm) | Provenance & Freshness | Smuggler | Merchant | Dockwarden | S-M | S-D | M-D | Archived Gate | Current Gate (`45-55%`) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: |
| `20001-20200` | Archived print split (recheck) | `47.125%` | `52.875%` | `50.000%` | **`43.25%`** | `51.00%` | `49.00%` | **8/8 passed** | **7/8 passed; gate failed** |
| `30001-30200` | Live `eve` slot 0 (recheck) | `46.375%` | `55.000%` | `48.625%` | **`43.50%`** | `49.25%` | `53.50%` | **8/8 passed** | **7/8 passed; gate failed** |
| `30201-30400` | Live `eve` slot 1 (recheck) | **`37.375%`** | **`56.375%`** | **`56.250%`** | **`35.75%`** | **`39.00%`** | `48.50%` | **6/8 passed; gate failed** | **3/8 passed; gate failed** |
| `30401-30600` | **Fresh** live `eve` slot 2 | `52.750%` | `50.125%` | `47.125%` | `52.25%` | `53.25%` | `52.50%` | **8/8 passed** | **8/8 passed** |

### Candidates, Failures, Denials, and Portability Limits

Every negative test, rejected edit, guardrail denial, and non-Harbor boundary is recorded alongside the primary candidate in [docs/balance-record.md](docs/balance-record.md):

| Outcome Class | Proposal / Study | Observed Result | Verdict |
| --- | --- | --- | --- |
| **Insufficient nerf** | `tide_ledger.coinRefund: 2 -> 1` (`10001-10200`, `1001-1200`, `20001-20200`) | Smuggler remains `74.50%-78.63%` | **3/8 checks passed; gate failed**; export blocked |
| **Over-nerf** | `tide_ledger.coinRefund: 2 -> 0` (`10001-10100`, `10001-10200`) | Smuggler collapses to `25.75%` / `23.00%` | **4/8 archived, 3/8 current passed; gate failed**; export blocked |
| **Alternate cap** | `tide_ledger.triggersPerTurn: 3 -> 1` (`1001-1200`, `10001-10200`, `10001-10100`, `20001-20200`) | Passes archived gate (`8/8 passed`), misses current gate on `10001-10200` (`7/8 passed`, S-M `44.75%`) | Alternate regression only; never mixed with `draw: 0` |
| **Guardrail denials** | Out-of-bounds Harbor edits (`cost=0`, `3` cards, wrong card type, stale `from`) + Study bounds (`pace=30`, `strike_damage=20`), stale/cross-game digest, on-target & all-`null` abstentions | Rejected before approval or simulation (`0` prompts, `0` sims) | Denied programmatically |
| **Approval denials** | Valid Harbor (`cost: 2 -> 3`) and Trial Race (`pace: 8 -> 10`) proposals denied by automated test driver | `trial: null`, `0` holdouts reserved, baseline untouched | Denied safely |
| **Logs-only / unmeasured** | Synthetic `cinder-run` (`examples/duration-study.json`: `12` finite, `1 null`, `2` blitz = `15` rows, mean `238s`), synthetic `bastion-skirmish` (`examples/win-loss-logs-only.json`, marked `observed`: `18/24` finite wins = `75.00%`, `1 null`, `2` warden = `27` rows; not real human data), plus observed-source Harbor & Arena | Returns `hypothesis-only` (`trial: null`, `0` holdouts reserved, no causal fix claimed) | No unverified causal claim |
| **Portability (duration)** | **Trial Race** `pace: 8 -> 10` (`200` matched courses/arm on `30001-30200` and `30201-30400`, live `eve`, auto driver) | Mean duration `64.99s -> 51.99s` and `65.02s -> 52.02s` (target `50-54s`) | **PASS** (duration objective; zero live writes) |
| **Portability (non-card win/loss, live `eve`)** | **Arena Duel** `vanguard.strike_damage: 12 -> 10` (`200` fresh initiative-swapped seeds `30001-30200` = `400` duels/arm; local source-registered 1v1 combat adapter, automated test driver) | Vanguard **`86.75% (347/400) -> 48.75% (195/400)`**, Ranger `13.25% -> 51.25%` (target `45-55%`) | **PASS (`validated`)**; simulated model, zero live writes |
| **Portability (non-card sensitivity, service tests)** | **Arena Duel** direct service/simulator checks (distinct from live `eve`): `strike_damage 12->11` (`30201-30400`), `12->9` (`30401-30600`), `armor 2->1` (`30401-30600`) | Vanguard `73.25% (293/400)`, `22.00% (88/400)`, and `76.00% (304/400)` | **FAIL** (distinguishes valid edit from weak / over-nerf) |

- **Simulation, portability & approval scope:** Harbor Guild pairs two fixed deterministic bots (`greedy-tempo` on odd seeds, `engine-first` on even seeds) with seed-paired bootstrap 95% CIs (`1,000` resamples). Arena Duel uses a local source-registered 1v1 deterministic combat model (not an untested universal simulator). Synthetic logs-only fixtures (`cinder-run` and `bastion-skirmish`, even when marked `source: "observed"`) are not real human playtest data and remain `hypothesis-only`. In all 11 controlled live `eve` study-tool sessions (`scripts/check-live-study.ts`), the automated test driver both prescribed the exact candidate edit payload and supplied the approval/denial decision (checking routing, approval pause, and evaluation rather than unconstrained parameter choice; unconstrained single-edit selection was observed separately in the earlier 50-pair legacy Harbor diagnostic `scripts/diagnose-live-local.ts` Session 1 and a separate local browser-assisted Trial Race check), with zero live writes.
- **Historical print artifacts:** The files in `shared/sample-exports/` belong exclusively to the archived print edition (`20001-20200`, older `42-58%` / `36-64%` gate). Current exporter code blocks generating new print artifacts unless all `8/8` current `45-55%` checks pass.

---

## Reproducing the Balancing Record Locally

Verify every checksum, cohort, failed candidate, guardrail denial, Trial Race holdout, imported log study, and redacted live `eve` receipt from a clean checkout with **zero secrets, zero network calls, and zero file mutations**:

```bash
# Recompute every table and cross-check docs/balance-record.json + archived export SHA-256s
node scripts/reproduce-balance-record.ts --verify

# Run the core simulator, patch policy, holdout, and study test suite
node --test game/tests/*.test.ts

# Optional targeted policy, approval-binding, and study checks
node scripts/check-harbor-band.ts
node scripts/check-study-workflow.ts
node scripts/check-study-approval.mjs
./node_modules/.bin/tsx scripts/check-export-policy-gate.ts
```

Pass `--write` to `scripts/reproduce-balance-record.ts` only if you intentionally want to regenerate `docs/balance-record.json`.

---

## Prerequisites

Use `mise` to provide **Node 26** and **npm 11**, then install dependencies cleanly with `npm ci`:

```bash
mise install
npm ci
```

## Running the Local App (Root)

Plain `npm run dev` **does not** bind Next.js to loopback. Always bind explicitly to `127.0.0.1` and configure the local model environment variables for the Next.js bundled agent:

```bash
export LOCAL_LLM_BASE_URL=http://127.0.0.1:11435/v1
export LOCAL_LLM_MODEL=qwen3-4b-instruct
npm run dev -- --hostname 127.0.0.1 --port 3099
```

- Designer lab + local table: `http://127.0.0.1:3099/`
- Distraction-free table: `http://127.0.0.1:3099/table`

### Optional Separate Diagnostic (`eve`)

To run the separate headless `eve` diagnostic on loopback:

```bash
npm exec -- eve dev --host 127.0.0.1 --port 2138 --no-ui
```

## Building & Previewing `showcase/`

`showcase/` builds static files only into `showcase/out/`:

```bash
cd showcase
npm ci && npm run build
python3 -m http.server 3010 --bind 127.0.0.1 --directory out
```

Preview locally at `http://127.0.0.1:3010/`.

## Sample Exports (`shared/sample-exports/`)

![The Chart House with the print-and-play card sheet and paired match data downloads](docs/images/chart-house.jpg)

Historical draw-0 sample exports from the **archived print edition** (`20001-20200`, older `42-58%` / `36-64%` gate) live in `shared/sample-exports/`:

- `shared/sample-exports/harbor-guild-tide-ledger-draw-0.csv`
- `shared/sample-exports/harbor-guild-tide-ledger-draw-0.pdf`

The recorded showcase and film run locally; no Vercel deployment is needed. The full lab stays local. A compatible model server must already be listening at the loopback URL above to use live eve features.
