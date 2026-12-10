import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { DEFAULT_SPLITS, type SimulationSummary } from "../../shared/contracts";
import { runExplorationSimulation } from "../lib/simulator-runner";
import { recordExploration } from "../lib/lab-store";

export default defineWorkflowTool({
  description:
    "Run a deterministic side-swapped exploration simulation across all three Harbor Guild matchups, returning matchup win rates with paired bootstrap 95% CIs, card-played lift, co-play pairs, and real high-impact match replay traces.",
  inputSchema: z.object({
    startSeed: z.number().int().min(1).default(DEFAULT_SPLITS.exploration.startSeed),
    pairCount: z.number().int().min(10).max(500).default(DEFAULT_SPLITS.exploration.pairCount),
  }),
  async execute({ startSeed, pairCount }) {
    "use workflow";
    const summary = await executeExplorationStep(startSeed, pairCount);
    return summary;
  },
  toModelOutput(summary) {
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
    const archLines = (["smuggler", "merchant", "dockwarden"] as const).map((a) => {
      const ci = summary.archetypeWinRates[a];
      return `- ${a}: ${pct(ci.mean)} (95% CI [${pct(ci.lower95)}, ${pct(ci.upper95)}])`;
    });
    const matchupLines = summary.matchups.map(
      (m) =>
        `- ${m.deckA} vs ${m.deckB}: ${pct(m.deckAWinRate)} (median win turn ${m.medianWinTurn}, stalemate ${pct(m.stalemateRate)})`,
    );
    const liftLines = summary.cardLift
      .slice(0, 6)
      .map(
        (c) =>
          `- ${c.cardId} (${c.cardName}, ${c.archetype}): lift ${(c.winRateLift * 100).toFixed(1)}pp, WR played ${pct(c.winRateWhenPlayed)} vs not ${pct(c.winRateWhenNotPlayed)}, avg turn ${c.avgTurnPlayed.toFixed(1)}`,
      );
    const pairLines = summary.topCoPlayPairs
      .slice(0, 4)
      .map(
        (p) =>
          `- ${p.cardAId} + ${p.cardBId} (${p.archetype}): ${p.sameTurnCount} co-plays, WR ${pct(p.winRateWhenCoPlayed)}`,
      );
    const replayLines = summary.featuredReplays
      .slice(0, 2)
      .map(
        (r) =>
          `- Replay seed=${r.seed} (${r.p1Archetype} vs ${r.p2Archetype}, winner=${r.winnerArchetype} on T${r.winTurn}): ${r.highlightSummary}`,
      );
    return {
      type: "text" as const,
      value: [
        `Exploration Run ${summary.runId} | ${summary.split.label} (${summary.split.pairCount} side-swapped pairs/matchup)`,
        `P1 Win Rate: ${pct(summary.overallP1WinRate)} | Stalemate: ${pct(summary.overallStalemateRate)}`,
        "Archetype Win Rates:",
        ...archLines,
        "Matchups:",
        ...matchupLines,
        "Top Card-Played Win-Rate Lift:",
        ...liftLines,
        "Top Co-Play Pairs:",
        ...pairLines,
        "Observed Featured Replays:",
        ...replayLines,
        `Caveat: ${summary.policyCaveat}`,
      ].join("\n"),
    };
  },
});

async function executeExplorationStep(
  startSeed: number,
  pairCount: number,
): Promise<SimulationSummary> {
  "use step";
  const summary = await runExplorationSimulation({
    split: "exploration",
    startSeed,
    pairCount,
  });
  await recordExploration(summary);
  return summary;
}
