# Game Studies for Designers

PlaytestForge is a local game auto-balancer. Harbor Guild is one playable demo powered by deterministic simulated player behavior, not people.

Game Studies let you inspect metrics, check sample sufficiency, and trial single numeric tunable edits across built-in simulations or your own imported match logs. **Win/loss outcomes (`1` = win, `0` = loss) transfer across game genres** without cards, coins, or a specific engine, while non-win-rate objectives (such as Trial Race's finish-time target in seconds) use the exact same study ABI and approval gate.

## Built-In vs. Imported Studies

| Study Key | Type | Genre & Objective | Evaluation Mode |
| --- | --- | --- | --- |
| `harbor-guild` | Built-in registered profile | Card game — paired bot win-rate balance (`0.45–0.55` for each guild and matchup) | Evaluates on fresh held-out seeds |
| `arena-duel` | Built-in registered profile | Non-card 1v1 skirmish — initiative-swapped win-rate balance (`0.45–0.55` for both `vanguard` and `ranger`) | Evaluates on fresh held-out seeds |
| `trial-race` | Built-in registered profile | Duration study — ~520 m courses, ~8 m/s pace, target mean `50–54 s` | Evaluates on fresh held-out seeds |
| `<sha256>` | Imported study file | Custom win/loss or numeric metric and target from your JSON | Hypothesis only (no simulator run) |

- **Built-in registered profiles:** Only trusted source-registered local adapters selected by explicit identifier can run fresh held-out seed validation. PlaytestForge never imports or executes arbitrary code paths supplied by uploaded data. If a validation gate fails, the edit is **not validated**.
- **Imported historical-only studies:** PlaytestForge checks bounds, counts, missing (`null`) rows, and target alignment, then produces a **hypothesis only** (`trial: null`). Naming a win/loss metric in a log file does **not** create a simulator; logs show correlation, not causation, so untried edits must be tested in your own game build or simulator.

## How a Study Run Works

1. The agent calls `inspect_study({ studyKey })` and reports the selected group, metric, units, target range, `minSamples`, finite sample count, missing (`null`) count, and data `source` (`observed` or `simulated`). Raw rows are never sent to the model.
2. If the metric is already on target or finite samples are below `minSamples`, the agent abstains instead of proposing an edit.
3. Otherwise, the agent gives a factual diagnosis and proposes a single in-bounds numeric edit (`id`, `from`, `to`) via `trial_study_edit`. The tool verifies both the canonical `studyDigest` and readable `scopeLabel` from inspection so the approval prompt names the exact game, rules version, and dataset.
4. Each exact `trial_study_edit` call requires its own durable approval or denial before running a matched simulation or recording a hypothesis-only proposal. No automatic live writes are ever performed.

## Importing a Custom Historical-Only Study

Run the import CLI from the repository root:

```bash
# Synthetic duration log fixture (cinder-run)
node_modules/.bin/tsx scripts/import-study.ts --file examples/duration-study.json

# Synthetic win/loss log fixture (bastion-skirmish; schema source="observed", not real human telemetry)
node_modules/.bin/tsx scripts/import-study.ts --file examples/win-loss-logs-only.json
```

The command validates the file against the study ABI (`shared/balance-study.ts`) and prints the `sha256` study key you pass to the agent.

- `examples/duration-study.json` is a synthetic fixture of simulated duration rows for `cinder-run` (`match_duration` in `s`, including a `null` missing row and a second uninspected group).
- `examples/win-loss-logs-only.json` is a **synthetic fixture** (**not** real human playtest telemetry) for `bastion-skirmish` (`win-rate` as `1`/`0` fraction for `striker`, including a `null` aborted match and a second `warden` side). Its schema `data.source` field is set to `"observed"` solely to exercise the historical-only observed-source code path and verify that imported win/loss logs produce a `hypothesis-only` proposal (`trial: null`) with zero holdout reservation.

### Study JSON ABI

```json
{
  "schemaVersion": 1,
  "profile": {
    "gameId": "short-game-id",
    "rulesVersion": "0.1.0",
    "metric": {
      "id": "win-rate",
      "unit": "fraction",
      "group": "side-a",
      "target": [0.45, 0.55],
      "minSamples": 40
    },
    "tunables": [
      {
        "id": "side_a.damage",
        "current": 12,
        "min": 8,
        "max": 14,
        "step": 1
      }
    ]
  },
  "data": {
    "id": "batch-01",
    "gameId": "short-game-id",
    "rulesVersion": "0.1.0",
    "metricId": "win-rate",
    "source": "observed",
    "rows": [
      { "matchId": "m-01", "group": "side-a", "value": 1, "seed": 101 },
      { "matchId": "m-02", "group": "side-a", "value": 0, "seed": 102 },
      { "matchId": "m-03", "group": "side-a", "value": null }
    ]
  }
}
```

### Data Rules

- `schemaVersion` must be `1`.
- `data.gameId`, `data.rulesVersion`, and `data.metricId` must match `profile`.
- `data.source` must be `"observed"` or `"simulated"`.
- Every `(matchId, group)` pair must be unique.
- For win/loss studies, encode each side's outcome as `1` (win) or `0` (loss) with `unit: "fraction"`. Use `null` for missing or aborted matches; never substitute `0`.
- `seed` is optional and numeric.
- Use short, simple ASCII IDs. Do not include PII or file paths anywhere in the study file.

## Adding a Trusted Local Adapter for a New Game

To let PlaytestForge test an approved edit on fresh matched simulations (instead of returning `hypothesis-only`), a designer registers a small, deterministic local adapter in source code — **never** by passing an executable path inside uploaded JSON:

1. **Define a deterministic match/world runner (`agent/lib/study-adapters.ts`):**
   - Given `(seed, symmetrySwap, tunableValues)`, run one deterministic match or world and return the side outcomes (`1`/`0`) or numeric metric.
   - Use **symmetric matched worlds** (for example, side/initiative swaps on identical per-seed RNG streams) so baseline and candidate arms face the exact same world conditions.
2. **Build the canonical discovery study (`build<Game>Demo()`):**
   - Populate discovery rows on fixed seeds (`1..200`), parse via `parseStudy(...)`, and bind the adapter to its exact `studyDigest(study)`.
3. **Implement the held-out evaluator (`evaluate<Game>(trusted, edit, startSeed)`):**
   - Apply only the single approved numeric edit (`edit.id`, `edit.from -> edit.to`).
   - Run both baseline and candidate arms across the reserved disjoint holdout seeds (`startSeed .. startSeed + 199`) and return a `TrialSchema`-valid `Trial` (`before`, `after`, `sampleCountPerArm`, `passed`, `startSeed`, `endSeed`, `source: "simulated"`, `note`).
4. **Register the identifier explicitly:**
   - Add the study key to `DemoStudyKey` / `trustedKeyForGameId` / `demoStudy` / `evaluateTrusted` in `agent/lib/study-adapters.ts`, `BUILTIN_STUDY_KEYS` in `agent/lib/study-service.ts`, and `DemoKey` in `agent/lib/study-store.ts`.
   - Holdout reservations are isolated per `(gameId, rulesVersion)` digest in `.playtestforge-data/holdouts/`, so adding a new game never collides with Harbor Guild or Trial Race batches.

The same pattern works for any genre with measurable match outcomes (card games, arena brawlers, RTS skirmishes, shooters, sports, or solo duration/economy challenges).

## Recorded Study Results

> **Integration harness provenance:** In all live local `eve`/Qwen study sessions recorded below (`scripts/check-live-study.ts`), the automated test driver **both prescribed the exact candidate edit payload AND supplied the approval decision**. Those sessions verify tool routing, digest/scope binding, durable approval-gate enforcement, and held-out simulator evaluation — **not** autonomous model parameter choice and **not** human approval. None of the datasets below contain real human telemetry.

- **Harbor Guild (`harbor-guild`, card game, `tide_ledger.draw: 1 → 0`, simulated):**
  - **Archived gate (42–58% guild, 36–64% matchup):** Passed 8/8 on retune split `20001..20200` (Smuggler 90.1% → 47.1%), producing the historical PDF and CSV sample exports.
  - **Prior three batches rechecked under the current 45–55% gate (every guild and individual matchup):** All three failed — `20001..20200` (direct simulator recheck: Smuggler vs Merchant 43.25%, 7/8 checks passed), `30001..30200` (live `eve` integration run: 43.5%, 7/8 checks passed), and `30201..30400` (live `eve` integration run: 35.75%, 3/8 checks passed).
  - **Latest current-policy live `eve` integration trial (`30401..30600`):** Automated test driver prescribed `tide_ledger.draw: 1 → 0` and supplied approval. Passed **8/8** checks under the current 45–55% gate (**1,200 matches per arm**, `800` Smuggler appearances per arm), moving Smuggler win rate from **89.875% to 52.75%**. Because three prior batches failed the same policy, the live baseline stays unchanged and no new export was generated.
- **Arena Duel (`arena-duel`, non-card 1v1 combat win/loss, simulated):**
  - **Discovery (`seeds 1..200`, 400 initiative-swapped duels, 800 rows, 0 missing):** Vanguard won **89.50%** (`358/400`), off-target vs `[45%, 55%]`.
  - **Live local `eve`/Qwen integration trial (`seeds 30001..30200`, 400 initiative-swapped matched duels per arm):** Automated test driver prescribed `vanguard.strike_damage: 12 → 10` and supplied approval (`session_01M9EGAC...`, receipt `b644dcdd103c...`). Moved Vanguard win rate from **86.75% (`347/400`) to 48.75% (`195/400`)** (`-38.00 pp`), with Ranger at **51.25% (`205/400`)** — both sides inside `[45%, 55%]` (`validated`, `liveWritePerformed: false`).
  - **Direct service/simulator negative controls (not live `eve` sessions; verified in `scripts/check-study-workflow.ts`):**
    - Insufficient edit `vanguard.strike_damage: 12 → 11` on `seeds 30201..30400` (`400` duels/arm): Vanguard **89.75% (`359/400`) → 73.25% (`293/400`)**, Ranger **26.75%** — **FAIL**.
    - Over-nerf `vanguard.strike_damage: 12 → 9` on `seeds 30401..30600` (`400` duels/arm): Vanguard **89.25% (`357/400`) → 22.00% (`88/400`)**, Ranger **78.00%** — **FAIL**.
    - Secondary tunable `vanguard.armor: 2 → 1` on `seeds 30401..30600` (`400` duels/arm, same seed batch as `12 → 9`): Vanguard **89.25% (`357/400`) → 76.00% (`304/400`)**, Ranger **24.00%** — **FAIL**.
- **Bastion Skirmish (`examples/win-loss-logs-only.json`, synthetic historical-only win/loss fixture; schema `source: "observed"`, not real human telemetry):**
  - **Live local `eve`/Qwen integration run (`session_01M9EGGK...`, receipt `416d647193af...`):** Inspected `24` finite synthetic `striker` outcomes (**75.00%**, `18/24`) + `1` `null` missing row across `27` total rows. Automated test driver prescribed `striker.base_damage: 18 → 16` and supplied approval. Returned **`hypothesis-only`** (`trial: null`, zero holdout reservation) because no trusted simulator is registered.
- **Trial Race (`trial-race`, duration in seconds, `pace: 8 → 10`, simulated):**
  - **Live local `eve`/Qwen integration trials:** Automated test driver prescribed `pace: 8 → 10` and supplied approval across two disjoint 200-course batches: `30001..30200` (**64.99 s → 51.99 s**) and `30201..30400` (**65.02 s → 52.02 s**), both inside its `50–54 s` target. No live game was changed.
- All results above come from deterministic simulators or synthetic test fixtures, not human player telemetry.

## Harbor Guild Legacy Exports

When you need Harbor Guild's original detailed artifacts—printed cards (PDF) and validation data (CSV), match replays, and paired bot runs (`Greedy-Tempo` and `Engine-First`, target 45–55% for every guild and matchup)—use the legacy Harbor workflow (`inspect_game`, `run_exploration`, `propose_patch`, `validate_and_export`, `balance_run`).

- Seed splits are fixed: discovery `1..200`, initial validation `10001..10200`, retune validation `20001..20200`.
- A historical split is never presented as fresh twice.
- Patches are exported as artifacts and never applied directly to the live game.

## Usable Designer Prompts

- **Inspect and balance Harbor Guild (study mode):**
  `Inspect study harbor-guild. Report the group, metric, units, target, sample counts, and source, then propose one in-bounds edit if warranted.`
- **Inspect and balance Arena Duel (non-card win/loss study):**
  `Inspect study arena-duel. Report the group, metric, units, target, sample counts, and source, then propose one in-bounds numeric edit for approval.`
- **Inspect and tune Trial Race (duration objective):**
  `Inspect study trial-race and compare the measured mean finish time against the 50–54 s target. If an edit is warranted, propose one in-bounds numeric change for approval.`
- **Review an imported historical-only win/loss or duration study:**
  `Inspect imported study <sha256>. Summarize finite and missing counts, tell me whether data is sufficient, and give a hypothesis-only single-parameter recommendation without claiming causation.`
- **Run Harbor Guild legacy card & replay export:**
  `Run the legacy Harbor Guild workflow on discovery seeds 1..200 with both bot policies, validate on fresh seeds 10001..10200, and export the printed cards PDF/CSV and replays without modifying the live game.`
