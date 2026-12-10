"use client";

import React from "react";
import { Button } from "@ui-sdk/react/button";
import type { ArchetypeId, SimulationSummary } from "@/shared/contracts";
import { DEFAULT_VALIDATION_GATE } from "@/shared/contracts";
import { AlertIcon, ArchetypeGlyph } from "./icons";
import { ARCHETYPE_META, clampPct, fmtPct } from "./ui-helpers";

interface BaselineAuditPanelProps {
  readonly exploration: SimulationSummary | null;
  readonly isBusy: boolean;
  readonly onRunExploration: () => void;
  readonly onInspectReplay?: (matchId: string) => void;
}

const ARCHETYPES: readonly ArchetypeId[] = ["smuggler", "merchant", "dockwarden"];

export function BaselineAuditPanel({
  exploration,
  isBusy,
  onRunExploration,
  onInspectReplay,
}: BaselineAuditPanelProps) {
  const bandLow = DEFAULT_VALIDATION_GATE.minArchetypeWinRate * 100;
  const bandHigh = DEFAULT_VALIDATION_GATE.maxArchetypeWinRate * 100;

  return (
    <section
      id="audit-baseline"
      data-testid="audit-baseline"
      className="ptf-section"
      aria-label="Baseline Exploration Audit"
    >
      <div className="ptf-section-header">
        <div className="ptf-section-title-row">
          <div>
            <div className="ptf-section-eyebrow">Step 1 · Seeded Side-Swapped Exploration</div>
            <h2 className="ptf-section-title">Baseline Matchup Audit &amp; Card Lift</h2>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {exploration ? (
            <span className="ptf-badge ptf-badge-teal ptf-mono">
              {exploration.split.label} · {exploration.matchups.reduce((s, m) => s + m.totalGames, 0)} games
            </span>
          ) : (
            <span className="ptf-badge">Awaiting Real Simulation</span>
          )}
        </div>
      </div>

      <div className="ptf-section-body">
        {!exploration ? (
          <div className="ptf-empty-box">
            <strong style={{ color: "var(--pf-ink)", fontSize: "0.95rem" }}>
              No exploration metrics measured yet
            </strong>
            <span style={{ maxWidth: 460, fontSize: "0.82rem" }}>
              Run the deterministic side-swapped simulator on exploration seeds 1–200 (200 paired seeds = 400
              games per matchup) to measure win rates, paired bootstrap 95% CIs, and card-played lift.
            </span>
            <Button
              className="ptf-btn ptf-btn-primary"
              disabled={isBusy}
              onClick={onRunExploration}
            >
              {isBusy ? "Running Exploration…" : "Run Exploration Split"}
            </Button>
          </div>
        ) : (
          <>
            {/* Guild Overall Win Rates with Paired Bootstrap 95% CI */}
            <div className="ptf-kpi-row">
              {ARCHETYPES.map((arch) => {
                const ci = exploration.archetypeWinRates[arch];
                const meta = ARCHETYPE_META[arch];
                const outOfBand =
                  ci.mean > DEFAULT_VALIDATION_GATE.maxArchetypeWinRate ||
                  ci.mean < DEFAULT_VALIDATION_GATE.minArchetypeWinRate;
                return (
                  <div key={arch} className="ptf-kpi-card">
                    <div className="ptf-kpi-label">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <ArchetypeGlyph archetype={arch} size={13} />
                        {meta.label}
                      </span>
                      <span className={`ptf-badge ${outOfBand ? "ptf-badge-fail" : "ptf-badge-pass"}`}>
                        {outOfBand ? "Out of Band" : "In Band"}
                      </span>
                    </div>
                    <div className="ptf-kpi-value" style={{ color: meta.color }}>
                      {fmtPct(ci.mean)}
                    </div>
                    <div className="ptf-kpi-sub ptf-mono">
                      95% CI [{fmtPct(ci.lower95)}, {fmtPct(ci.upper95)}]
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Side-Swapped Matchup Win-Rate Bars with Paired Bootstrap CI Whiskers */}
            <div className="ptf-matchup-list">
              {exploration.matchups.map((m) => {
                const aMeta = ARCHETYPE_META[m.deckA];
                const bMeta = ARCHETYPE_META[m.deckB];
                const low = clampPct(m.deckAWinRateCI.lower95);
                const high = clampPct(m.deckAWinRateCI.upper95);
                const mean = clampPct(m.deckAWinRate);

                return (
                  <div key={`${m.deckA}-${m.deckB}`} className="ptf-matchup-row">
                    <div>
                      <div style={{ fontWeight: 750, fontSize: "0.84rem" }}>
                        <span style={{ color: aMeta.color }}>{aMeta.shortLabel}</span>{" "}
                        <span style={{ color: "var(--pf-ink-soft)", fontWeight: 500 }}>vs</span>{" "}
                        <span style={{ color: bMeta.color }}>{bMeta.shortLabel}</span>
                      </div>
                      <div className="ptf-mono" style={{ fontSize: "0.73rem", color: "var(--pf-ink-soft)" }}>
                        {m.pairCount} paired seeds · {m.totalGames} games
                      </div>
                    </div>

                    <div>
                      <div className="ptf-ci-track" title={`Target band ${bandLow.toFixed(0)}%–${bandHigh.toFixed(0)}%`}>
                        <div
                          className="ptf-ci-band"
                          style={{ left: `${bandLow}%`, width: `${bandHigh - bandLow}%` }}
                        />
                        <div className="ptf-ci-midline" />
                        <div
                          className="ptf-ci-whisker"
                          style={{
                            left: `${low}%`,
                            width: `${Math.max(1.5, high - low)}%`,
                            background: aMeta.color,
                          }}
                        />
                        <div
                          className="ptf-ci-dot"
                          style={{ left: `${mean}%`, background: aMeta.color }}
                        />
                      </div>
                      <div
                        className="ptf-mono"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: "0.71rem",
                          color: "var(--pf-ink-soft)",
                          marginTop: 3,
                        }}
                      >
                        <span>
                          {aMeta.shortLabel}: <strong>{fmtPct(m.deckAWinRate)}</strong> [{fmtPct(m.deckAWinRateCI.lower95)},{" "}
                          {fmtPct(m.deckAWinRateCI.upper95)}]
                        </span>
                        <span>P1 WR: {fmtPct(m.p1WinRate)}</span>
                      </div>
                    </div>

                    <div className="ptf-mono" style={{ fontSize: "0.74rem", textAlign: "right", color: "var(--pf-ink-soft)" }}>
                      <div>
                        Med Turn <strong>{m.medianWinTurn.toFixed(1)}</strong> · P90 {m.p90WinTurn.toFixed(1)}
                      </div>
                      <div>Stalemate {fmtPct(m.stalemateRate)}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Card-Played Win-Rate Lift & Top Co-Played Pairs */}
            <div className="ptf-data-grid-2">
              <div style={{ border: "1px solid var(--pf-rule)", borderRadius: 8, overflow: "hidden" }}>
                <table className="ptf-table">
                  <thead>
                    <tr>
                      <th>Top Win-Rate Lift Cards</th>
                      <th>Played WR</th>
                      <th>Lift</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exploration.cardLift.slice(0, 5).map((c) => (
                      <tr key={c.cardId}>
                        <td>
                          <strong>{c.cardName}</strong>{" "}
                          <span className={`ptf-badge ${ARCHETYPE_META[c.archetype].badgeClass}`} style={{ padding: "1px 6px", fontSize: "0.66rem" }}>
                            {ARCHETYPE_META[c.archetype].shortLabel}
                          </span>
                        </td>
                        <td className="ptf-mono">{fmtPct(c.winRateWhenPlayed)}</td>
                        <td
                          className="ptf-mono"
                          style={{
                            fontWeight: 750,
                            color: c.winRateLift > 0.05 ? "var(--pf-fail)" : "var(--pf-ink)",
                          }}
                        >
                          {c.winRateLift >= 0 ? "+" : ""}
                          {(c.winRateLift * 100).toFixed(1)} pp
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ border: "1px solid var(--pf-rule)", borderRadius: 8, overflow: "hidden" }}>
                <table className="ptf-table">
                  <thead>
                    <tr>
                      <th>Top Co-Played Pairs</th>
                      <th>Pair WR</th>
                      <th>Turns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exploration.topCoPlayPairs.slice(0, 5).map((pair) => (
                      <tr key={`${pair.cardAId}-${pair.cardBId}`}>
                        <td>
                          <strong>{pair.cardAName}</strong> + {pair.cardBName}
                        </td>
                        <td className="ptf-mono" style={{ fontWeight: 750 }}>
                          {fmtPct(pair.winRateWhenCoPlayed)}
                        </td>
                        <td className="ptf-mono">{pair.sameTurnCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Honest Bot-Policy Caveat + Replay Shortcut */}
            <div className="ptf-caveat-box">
              <AlertIcon size={16} />
              <div style={{ flex: 1 }}>
                <strong>Heuristic Bot Scope Caveat:</strong> {exploration.policyCaveat} Overall P1 win rate:{" "}
                <span className="ptf-mono">{fmtPct(exploration.overallP1WinRate)}</span> · Turn-12 stalemate:{" "}
                <span className="ptf-mono">{fmtPct(exploration.overallStalemateRate)}</span> · Runtime:{" "}
                <span className="ptf-mono">
                  {exploration.executionProvenance.mode} ({exploration.executionProvenance.durationMs} ms)
                </span>
                .
              </div>
              {onInspectReplay && exploration.featuredReplays[0] ? (
                <Button
                  className="ptf-btn ptf-btn-sm"
                  onClick={() => onInspectReplay(exploration.featuredReplays[0].matchId)}
                >
                  View Replay
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
