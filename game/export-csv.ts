import type { PairedValidationReport, SimulationSummary } from "../shared/contracts.ts";

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function row(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map(csvCell).join(",");
}

/** Export a paired validation report (baseline vs patched on identical validation seeds) as a legible CSV. */
export function exportValidationCsv(report: PairedValidationReport): string {
  const lines: string[] = [];

  lines.push(
    row([
      "section",
      "subject",
      "metric",
      "baseline_value",
      "patched_value",
      "paired_delta",
      "ci95_lower",
      "ci95_upper",
      "split_label",
      "reused_split",
      "gate_status",
      "notes",
    ])
  );

  lines.push(
    row([
      "meta",
      report.patch.patchId,
      "patch_title",
      "",
      report.patch.title,
      "",
      "",
      "",
      report.split.label,
      report.split.reusedValidationSplit,
      report.gate.passed ? "PASSED" : "FAILED",
      report.baseline.policyCaveat,
    ])
  );

  for (const edit of report.patch.edits) {
    lines.push(
      row([
        "patch_edit",
        edit.cardId,
        edit.field,
        edit.from,
        edit.to,
        edit.to - edit.from,
        "",
        "",
        report.split.label,
        report.split.reusedValidationSplit,
        report.gate.passed ? "PASSED" : "FAILED",
        report.patch.rationale,
      ])
    );
  }

  for (const arch of ["smuggler", "merchant", "dockwarden"] as const) {
    const baseCI = report.baseline.archetypeWinRates[arch];
    const patCI = report.patched.archetypeWinRates[arch];
    const deltaCI = report.archetypeDeltas[arch];
    lines.push(
      row([
        "archetype_summary",
        arch,
        "win_rate",
        baseCI.mean.toFixed(4),
        patCI.mean.toFixed(4),
        deltaCI.mean.toFixed(4),
        deltaCI.lower95.toFixed(4),
        deltaCI.upper95.toFixed(4),
        report.split.label,
        report.split.reusedValidationSplit,
        report.gate.passed ? "PASSED" : "FAILED",
        `Paired bootstrap 95% CI over ${report.split.pairCount * 2} seed pairs (${deltaCI.resamples} resamples)`,
      ])
    );
  }

  for (const md of report.matchupDeltas) {
    lines.push(
      row([
        "matchup_delta",
        `${md.deckA}_vs_${md.deckB}`,
        "deck_a_win_rate",
        md.baselineWinRate.toFixed(4),
        md.patchedWinRate.toFixed(4),
        md.delta.toFixed(4),
        md.deltaCI.lower95.toFixed(4),
        md.deltaCI.upper95.toFixed(4),
        report.split.label,
        report.split.reusedValidationSplit,
        report.gate.passed ? "PASSED" : "FAILED",
        `median_turn ${md.baselineMedianTurn.toFixed(1)} -> ${md.patchedMedianTurn.toFixed(1)}; stalemate ${(md.baselineStalemateRate * 100).toFixed(1)}% -> ${(md.patchedStalemateRate * 100).toFixed(1)}%`,
      ])
    );
  }

  for (const check of report.gate.checks) {
    lines.push(
      row([
        "gate_check",
        check.id,
        check.label,
        "",
        check.observed,
        "",
        "",
        "",
        report.split.label,
        report.split.reusedValidationSplit,
        check.passed ? "PASSED" : "FAILED",
        `threshold: ${check.threshold}`,
      ])
    );
  }

  for (const card of report.patched.cardLift) {
    const baseCard = report.baseline.cardLift.find((c) => c.cardId === card.cardId);
    lines.push(
      row([
        "card_lift",
        card.cardId,
        card.cardName,
        baseCard ? baseCard.winRateLift.toFixed(4) : "",
        card.winRateLift.toFixed(4),
        baseCard ? (card.winRateLift - baseCard.winRateLift).toFixed(4) : "",
        "",
        "",
        report.split.label,
        report.split.reusedValidationSplit,
        report.gate.passed ? "PASSED" : "FAILED",
        `archetype=${card.archetype}; games_played=${card.gamesPlayedIn}; avg_turn=${card.avgTurnPlayed.toFixed(2)}`,
      ])
    );
  }

  return lines.join("\n") + "\n";
}

/** Export a single simulation summary (e.g. exploration baseline) as CSV. */
export function exportSimulationCsv(summary: SimulationSummary): string {
  const lines: string[] = [];
  lines.push(
    row([
      "section",
      "subject",
      "metric",
      "value",
      "ci95_lower",
      "ci95_upper",
      "split_label",
      "notes",
    ])
  );

  for (const arch of ["smuggler", "merchant", "dockwarden"] as const) {
    const ci = summary.archetypeWinRates[arch];
    lines.push(
      row([
        "archetype",
        arch,
        "win_rate",
        ci.mean.toFixed(4),
        ci.lower95.toFixed(4),
        ci.upper95.toFixed(4),
        summary.split.label,
        summary.policyCaveat,
      ])
    );
  }

  for (const m of summary.matchups) {
    lines.push(
      row([
        "matchup",
        `${m.deckA}_vs_${m.deckB}`,
        "deck_a_win_rate",
        m.deckAWinRate.toFixed(4),
        m.deckAWinRateCI.lower95.toFixed(4),
        m.deckAWinRateCI.upper95.toFixed(4),
        summary.split.label,
        `p1_wr=${(m.p1WinRate * 100).toFixed(1)}%; median_turn=${m.medianWinTurn.toFixed(1)}; stalemate=${(m.stalemateRate * 100).toFixed(1)}%`,
      ])
    );
  }

  for (const c of summary.cardLift) {
    lines.push(
      row([
        "card_lift",
        c.cardId,
        c.cardName,
        c.winRateLift.toFixed(4),
        "",
        "",
        summary.split.label,
        `archetype=${c.archetype}; wr_played=${(c.winRateWhenPlayed * 100).toFixed(1)}%; avg_turn=${c.avgTurnPlayed.toFixed(2)}`,
      ])
    );
  }

  return lines.join("\n") + "\n";
}
