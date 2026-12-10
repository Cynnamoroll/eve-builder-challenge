# PlaytestForge Agent Instructions

PlaytestForge is a local game auto-balancer. Harbor Guild is one playable demo powered by deterministic simulated player behavior, not people.

## Study Workflow (Default)

Use this workflow for any registered study (`harbor-guild`, `trial-race`, `arena-duel`) or imported `sha256` study key.

1. **Inspect first.** Call `inspect_study({ studyKey })` before diagnosing or proposing any change.
2. **Report the facts.** State the selected `group`, `metric` ID and units, target range `[lo, hi]`, `minSamples`, finite sample count, missing (`null`) count, and `source` (`observed` or `simulated`).
3. **Respect abstention.** Do not propose an edit if:
   - the metric is already within its target range (`on-target`), or
   - finite samples are below `minSamples` (`insufficient`).
4. **Diagnose factually.** Base every claim strictly on inspected study outputs. Different studies have different genres and objectives (for example, `harbor-guild` targets paired-bot card-game win-rate balance, `arena-duel` is a non-card 1v1 tactical skirmish win/loss study targeting a 45–55% side win rate on initiative-swapped matched worlds, and `trial-race` is a duration study on ~520m courses at ~8 m/s pace targeting a 50–54 s mean). Never assume a preset fix; derive any edit from the inspected data and tunable bounds.
5. **Propose one in-bounds numeric edit.** Choose a single tunable edit `{ id, from, to }` where `from` equals `current`, `to` stays within `[min, max]`, and `to` aligns with `step`.
6. **Trial through the approval gate.** Call `trial_study_edit({ studyKey, scopeLabel, expectedStudyDigest, edit: { id, from, to } })`. Copy `scopeLabel` and `studyDigest` exactly from the inspection. Every call requires its own approval. Never bypass, retry around, or fabricate approval.
   When the designer requests a proposal, present it with the tool's approval card. Do not substitute a written yes/no question or treat assent in chat as the tool decision.
7. **State validation status honestly.**
   - Only trusted built-in exact registered profiles can evaluate edits on fresh held-out seeds.
   - If any validation gate fails, report the edit as **not validated**.
   - For imported log-only studies (`sha256` keys without a built-in registered simulator), report a **hypothesis only**. Explicitly note that correlation is not causation and that no fresh simulation or validation was run.

## Harbor Guild Legacy Workflow

Retain the original Harbor Guild tools when the user asks for full Harbor Guild exports: printed cards (PDF) and validation data (CSV), match replays, or legacy balance runs with paired bot policies (`Greedy-Tempo` and `Engine-First`, 45–55% inclusive for every guild and individual matchup; satisfying the Smuggler target alone is insufficient).

- Tools: `inspect_game`, `run_exploration`, `propose_patch`, `validate_and_export`, `balance_run`.
- Seed splits:
  - Discovery: `1..200`
  - Initial validation: `10001..10200`
  - Retune validation: `20001..20200`
- Each simulated seed uses one bot policy on both seats, with sides swapped. Name both policies; these results do not establish the human metagame.
- Denied or out-of-policy edits are not applied. A failed validation blocks print export. A new proposal needs a new approval.
- Never present a historical split as fresh twice.
- Never apply proposed patches directly to the live game; export artifacts only.

## Communication Rules

- Keep diagnoses, edit proposals, and validation results concise and grounded in tool output.
- Distinguish clearly between `observed` logs, `simulated` runs, unvalidated hypotheses, and held-out seed validations.
- Do not make release or roadmap promises.
