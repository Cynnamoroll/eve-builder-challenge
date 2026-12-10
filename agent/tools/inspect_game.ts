import { defineTool } from "eve/tools";
import { z } from "zod";
import { loadGameCatalog } from "../lib/simulator-runner";
import { readLabStore } from "../lib/lab-store";
import { PATCH_POLICY_LIMITS } from "../../shared/contracts";

export default defineTool({
  description:
    "Load the Harbor Guild card catalog, deck lists, rules constants, editable numeric policy bounds, and current lab revision history.",
  inputSchema: z.object({
    includeHistory: z.boolean().optional().default(true),
  }),
  async execute({ includeHistory }) {
    const [catalog, store] = await Promise.all([
      loadGameCatalog(),
      includeHistory ? readLabStore() : Promise.resolve(null),
    ]);
    return {
      catalog,
      policyLimits: PATCH_POLICY_LIMITS,
      usedValidationSeeds: store?.usedValidationSeeds ?? [],
      revisionCount: store?.revisions.length ?? 0,
      latestExplorationRunId: store?.latestExploration?.runId ?? null,
    };
  },
  toModelOutput(output) {
    const cardLines = output.catalog.cards.map((c) => {
      const stats = [
        `cost=${c.cost}`,
        `cargo=${c.cargo}`,
        ...(c.draw !== undefined ? [`draw=${c.draw}`] : []),
        ...(c.coinGain !== undefined ? [`coinGain=${c.coinGain}`] : []),
        ...(c.coinRefund !== undefined ? [`coinRefund=${c.coinRefund}`] : []),
        ...(c.triggersPerTurn !== undefined ? [`triggersPerTurn=${c.triggersPerTurn}`] : []),
        ...(c.comboBonus !== undefined ? [`comboBonus=${c.comboBonus}`] : []),
        ...(c.taxCoin !== undefined ? [`taxCoin=${c.taxCoin}`] : []),
      ];
      return `- ${c.id} (${c.name}, ${c.archetype} ${c.type}): ${stats.join(", ")} | ${c.rulesText}`;
    });
    const bounds = Object.entries(output.policyLimits.fieldBounds)
      .map(([k, b]) => `${k}:[${b.min}..${b.max}]`)
      .join(", ");
    return {
      type: "text" as const,
      value: [
        `Harbor Guild v${output.catalog.version} (winCargo=${output.catalog.winCargo}, turnCap=${output.catalog.turnCap})`,
        `Hard Patch Bounds: max ${output.policyLimits.maxCardsEdited} cards, integer fields only: ${bounds}`,
        `Used validation start seeds: ${output.usedValidationSeeds.join(", ") || "none"}`,
        "Cards:",
        ...cardLines,
      ].join("\n"),
    };
  },
});
