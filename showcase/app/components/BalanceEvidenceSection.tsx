"use client";

import currentBand from "../../data/harbor-band-check.json";
import React from "react";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import {
  Timeline,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTime,
  TimelineTitle,
} from "@ui-sdk/react/timeline";
import type { RecordedReplayBundle } from "./contracts";
import { ARCHETYPE_META, FIELD_LABELS, clampPct, fmtDeltaPp, fmtPct, formatPatchSummary } from "./ui-helpers";
import { AlertIcon, ArchetypeGlyph, ShieldCheckIcon } from "./icons";

interface BalanceEvidenceSectionProps {
  readonly bundle: RecordedReplayBundle;
}

export function BalanceEvidenceSection({ bundle }: BalanceEvidenceSectionProps) {
  const av = bundle.approvedValidation;
  const fg = bundle.failedGateDemo;
  const denied = bundle.deniedPatchDemo;
  const ex = bundle.exploration;

  const archetypes = ["smuggler", "merchant", "dockwarden"] as const;
  const archivedChecksById = new Map(av.gate.checks.map((chk) => [chk.id, chk]));
  const archivedBatchRecheck = currentBand.batches[0];
  const archivedPassCount = av.gate.checks.filter((chk) => chk.passed).length;
  const recheckPassCount = archivedBatchRecheck.checks.filter((chk) => chk.passed).length;
  const fgArchivedFailCount = fg ? fg.gate.checks.filter((chk) => !chk.passed).length : 0;

  return (
    <section id="balance-evidence" className="ptf-section">
      <div className="ptf-section-header">
        <div className="ptf-section-title-row">
          <div>
            <div className="ptf-section-eyebrow">Harbor Guild · Tide Ledger draw 1 → 0</div>
            <h2 className="ptf-section-title">
              {av.patch.title}
            </h2>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span className="ptf-badge ptf-badge-pass">
            <ShieldCheckIcon size={13} /> Fresh eve trial (30401–30600): 8/8
          </span>
          <span className="ptf-badge">
            Baseline stays · Archived exports
          </span>
        </div>
      </div>

      <div className="ptf-section-body">
        <aside className="ptf-caveat-box" aria-label="Gate status and cross-study summary">
          <div>
            <strong>Current Harbor gate: 45–55% for every guild and matchup (8 checks).</strong>
            <p>
              <strong>Fresh Harbor trial (seeds 30401–30600):</strong> Passed <strong>8/8</strong> across{" "}
              <strong>1,200 matches/arm</strong>, moving Smuggler{" "}
              <strong className="ptf-mono">89.875% → 52.75%</strong>. In all local{" "}
              <code>eve</code> harness runs below, the automated test driver <strong>prescribed the exact edit and supplied approval</strong>{" "}
              (testing routing, approval gates, and holdouts, not autonomous tuning or human approval). Live baseline stays unchanged and no new export was generated.
            </p>
            <p>
              <strong>Archived print edition &amp; three prior failures:</strong> The downloadable PDF/CSV (seeds 20001–20200) passed an older gate (42–58% guild, 36–64% matchup). Rechecked under 45–55%, all three prior batches failed: 20001–20200 (Smuggler vs Merchant 43.25%, 7/8), 30001–30200 (43.5%, 7/8), and 30201–30400 (35.75%, 3/8).
            </p>
            <p>
              <strong>Same local tools beyond cards (not second public games):</strong> Non-card{" "}
              <strong>Arena Duel</strong> (<code>vanguard.strike_damage: 12 → 10</code>, 400 duels/arm, seeds 30001–30200) moved Vanguard{" "}
              <strong className="ptf-mono">86.75% → 48.75%</strong> (Ranger 51.25%, inside 45–55%). Imported synthetic win/loss logs (<strong>Bastion Skirmish</strong>, <code>striker.base_damage: 18 → 16</code>) stayed{" "}
              <strong>hypothesis-only (untested; no simulator)</strong>. Separately, duration study{" "}
              <strong>Trial Race</strong> (<code>pace: 8 → 10</code>, 200 courses, seeds 30201–30400) moved finish time{" "}
              <strong className="ptf-mono">65.02 s → 52.02 s</strong> (target 50–54 s). All results use simulators or synthetic fixtures, not human telemetry.
            </p>
          </div>
        </aside>
        <Tabs defaultValue="approved">
          <TabsList className="ptf-tabs-list" aria-label="Balance evidence views">
            <TabsTab className="ptf-tabs-tab" value="approved">
              Paired trials
            </TabsTab>
            <TabsTab className="ptf-tabs-tab" value="failed-and-policy">
              Rejected changes
            </TabsTab>
            <TabsTab className="ptf-tabs-tab" value="exploration">
              Scouting notes
            </TabsTab>
          </TabsList>

          {/* TAB 1: Archived print edition paired breakdown (plots, replays & downloads) */}
          <TabsPanel value="approved" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ptf-gate-banner">
              <div>
                <div style={{ fontWeight: 800, fontSize: "0.86rem" }}>
                  Archived print edition split ({av.split.label})
                </div>
                <div style={{ fontSize: "0.77rem", marginTop: 2 }}>
                  Plots, replays, and downloadable PDF/CSV below come from this historical{" "}
                  <strong>{av.split.pairCount}-seed/matchup</strong> batch ({formatPatchSummary(av.patch, bundle.catalog.cards)}).
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", flexShrink: 0 }}>
                {av.patch.edits.map((e, i) => (
                  <div key={i} className="ptf-diff-numbers">
                    <span>{FIELD_LABELS[e.field]}</span>
                    <span className="ptf-diff-old">{e.from}</span>
                    <span>→</span>
                    <span className="ptf-diff-new">{e.to}</span>
                  </div>
                ))}
                <span className="ptf-badge ptf-badge-pass">Archived: {archivedPassCount}/8 PASS</span>
                <span className="ptf-badge ptf-badge-fail">Current: {recheckPassCount}/8 FAIL</span>
              </div>
            </div>

            {/* 3 Archetype Before -> After Cards (Archived Split: Seeds 20001-20200) */}
            <div className="ptf-kpi-row">
              {archetypes.map((arch) => {
                const meta = ARCHETYPE_META[arch];
                const before = av.baseline.archetypeWinRates[arch];
                const after = av.patched.archetypeWinRates[arch];
                const delta = av.archetypeDeltas[arch];
                return (
                  <div key={arch} className="ptf-kpi-card">
                    <div className="ptf-kpi-label">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: meta.color }}>
                        <ArchetypeGlyph archetype={arch} size={13} />
                        {meta.label}
                      </span>
                      <span className="ptf-badge ptf-mono">{fmtDeltaPp(delta.mean)}</span>
                    </div>

                    <div className="ptf-kpi-value">
                      <span style={{ color: "var(--pf-ink-soft)", fontSize: "0.98rem", textDecoration: "line-through", marginRight: 6 }}>
                        {fmtPct(before.mean)}
                      </span>
                      <span>→ {fmtPct(after.mean)}</span>
                    </div>

                    <Meter
                      className="ptf-meter"
                      value={Math.round(after.mean * 100)}
                      min={0}
                      max={100}
                      aria-label={`${meta.label} patched win rate on archived split`}
                    >
                      <MeterTrack className="ptf-meter-track">
                        <MeterIndicator
                          className="ptf-meter-indicator"
                          style={{ width: `${clampPct(after.mean)}%`, background: meta.color }}
                        />
                      </MeterTrack>
                    </Meter>

                    <div className="ptf-kpi-sub ptf-mono">
                      95% CI after: {fmtPct(after.lower95)}–{fmtPct(after.upper95)} · Archived 42%–58% · Current 45%–55%
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Paired Matchup Deltas (Archived Split: seeds 20001-20200) */}
            <div className="ptf-matchup-list">
              <div className="ptf-section-eyebrow">
                Paired Matchup Breakdown (Archived Print Edition Split: {av.split.label})
              </div>
              {av.matchupDeltas.map((md) => {
                const a = ARCHETYPE_META[md.deckA];
                const b = ARCHETYPE_META[md.deckB];
                const patchedMatchup = av.patched.matchups.find(
                  (m) => m.deckA === md.deckA && m.deckB === md.deckB,
                );
                const ci = patchedMatchup?.deckAWinRateCI;
                return (
                  <div key={`${md.deckA}-${md.deckB}`} className="ptf-matchup-row">
                    <div>
                      <div style={{ fontWeight: 750, fontSize: "0.84rem" }}>
                        {a.shortLabel} vs {b.shortLabel}
                      </div>
                      <div className="ptf-mono" style={{ fontSize: "0.73rem", color: "var(--pf-ink-soft)" }}>
                        Median turn: T{md.baselineMedianTurn} → T{md.patchedMedianTurn} · Stalemate{" "}
                        {fmtPct(md.patchedStalemateRate)}
                      </div>
                    </div>

                    <div className="ptf-ci-track" title="Current matchup target: 45%–55% (archived gate was 36%–64%)">
                      <div className="ptf-ci-band" style={{ left: "45%", width: "10%" }} />
                      <div className="ptf-ci-midline" />
                      {/* Baseline marker (muted hollow dot) */}
                      <div
                        className="ptf-ci-dot ptf-ci-dot-before"
                        style={{ left: `${clampPct(md.baselineWinRate)}%` }}
                        title={`Baseline: ${fmtPct(md.baselineWinRate)}`}
                      />
                      {/* Patched CI whisker & solid dot */}
                      {ci ? (
                        <div
                          className="ptf-ci-whisker"
                          style={{
                            left: `${clampPct(ci.lower95)}%`,
                            width: `${Math.max(clampPct(ci.upper95) - clampPct(ci.lower95), 1)}%`,
                          }}
                        />
                      ) : null}
                      <div
                        className="ptf-ci-dot"
                        style={{ left: `${clampPct(md.patchedWinRate)}%`, background: a.color }}
                        title={`Patched: ${fmtPct(md.patchedWinRate)}`}
                      />
                    </div>

                    <div className="ptf-mono" style={{ textAlign: "right", fontSize: "0.8rem", fontWeight: 750 }}>
                      <span style={{ color: "var(--pf-ink-soft)" }}>{fmtPct(md.baselineWinRate)}</span> →{" "}
                      <span>{fmtPct(md.patchedWinRate)}</span>
                      <div style={{ fontSize: "0.72rem", color: "var(--pf-ink-soft)" }}>{fmtDeltaPp(md.delta)}</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 8-Check Diagnostic Gate Table: Archived Gate vs Current Recheck on Seeds 20001-20200 */}
            <div style={{ overflowX: "auto" }}>
              <div className="ptf-section-eyebrow" style={{ marginBottom: 6 }}>
                Archived Split Gate Comparison (Seeds 20001–20200): Archived Gate vs. Current 45%–55% Recheck
              </div>
              <table className="ptf-table">
                <thead>
                  <tr>
                    <th>Diagnostic check (archived split 20001–20200)</th>
                    <th>Observed (Patched)</th>
                    <th>Archived gate ({archivedPassCount}/8)</th>
                    <th>Current recheck ({recheckPassCount}/8)</th>
                  </tr>
                </thead>
                <tbody>
                  {archivedBatchRecheck.checks.map((chk) => {
                    const archivedChk = archivedChecksById.get(chk.id);
                    return (
                      <tr key={chk.id}>
                        <td>{chk.label}</td>
                        <td className="ptf-mono" style={{ fontWeight: 700 }}>{chk.observed}</td>
                        <td>
                          <span className="ptf-mono" style={{ marginRight: 6 }}>
                            {archivedChk?.threshold ?? "—"}
                          </span>
                          {archivedChk ? (
                            <span className={`ptf-badge ${archivedChk.passed ? "ptf-badge-pass" : "ptf-badge-fail"}`}>
                              {archivedChk.passed ? "PASS" : "FAIL"}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <span className="ptf-mono" style={{ marginRight: 6 }}>{chk.threshold}</span>
                          <span className={`ptf-badge ${chk.passed ? "ptf-badge-pass" : "ptf-badge-fail"}`}>
                            {chk.passed ? "PASS" : "FAIL"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p style={{ margin: "8px 0 0", fontSize: "0.76rem", color: "var(--pf-ink-soft)" }}>
                Archived split (20001–20200) shown under both gates; the three failed current-gate batches and the passing 30401–30600 trial are summarized above.
              </p>
            </div>

            {/* Mandatory Bot-Policy Caveat */}
            <div className="ptf-caveat-box">
              <AlertIcon size={16} />
              <div>
                <strong>Bot-Policy Scope Caveat:</strong> {av.patched.policyCaveat}
              </div>
            </div>
          </TabsPanel>

          {/* TAB 2: Why Smaller Refund Failed & Policy Guardrail Denial */}
          <TabsPanel value="failed-and-policy" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ptf-data-grid-2">
              {/* Failed Gate Candidate #1 */}
              {fg ? (
                <div className="ptf-card-panel">
                  <div className="ptf-gate-banner" data-passed="false" style={{ marginBottom: 10 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: "0.86rem" }}>
                        Candidate #1 Failed Gate: {fg.patch.title}
                      </div>
                      <div style={{ fontSize: "0.75rem", marginTop: 2 }}>
                        Evaluated on {fg.split.label} under the archived gate (42%–58% guild, 36%–64% matchup).{" "}
                        {fg.gate.summary} Also fails the current 45%–55% gate.
                      </div>
                    </div>
                    <span className="ptf-badge ptf-badge-fail">{fgArchivedFailCount} / 8 FAILED</span>
                  </div>

                  <p style={{ margin: "0 0 8px", fontSize: "0.8rem", color: "var(--pf-ink-soft)" }}>
                    Halving Tide Ledger&apos;s coin refund (<code>2 → 1</code>) while leaving its bonus trigger
                    draw intact kept self-refilling hands alive: Smuggler fell only from{" "}
                    <strong className="ptf-mono">{fmtPct(fg.baseline.archetypeWinRates.smuggler.mean)}</strong>{" "}
                    to <strong className="ptf-mono">{fmtPct(fg.patched.archetypeWinRates.smuggler.mean)}</strong>{" "}
                    (above both the archived 42%–58% gate and the current 45%–55% gate), so export remained blocked.
                  </p>

                  <table className="ptf-table">
                    <thead>
                      <tr>
                        <th>Archetype ({fg.split.label})</th>
                        <th>Baseline</th>
                        <th>Refund 2→1</th>
                        <th>Archived gate (42%–58%)</th>
                        <th>Current gate (45%–55%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {archetypes.map((arch) => {
                        const b = fg.baseline.archetypeWinRates[arch].mean;
                        const p = fg.patched.archetypeWinRates[arch].mean;
                        const archivedOk = p >= fg.gate.policy.minArchetypeWinRate && p <= fg.gate.policy.maxArchetypeWinRate;
                        const currentOk = p >= currentBand.policy.minArchetypeWinRate && p <= currentBand.policy.maxArchetypeWinRate;
                        return (
                          <tr key={arch}>
                            <td>{ARCHETYPE_META[arch].label}</td>
                            <td className="ptf-mono">{fmtPct(b)}</td>
                            <td className="ptf-mono" style={{ fontWeight: 700 }}>{fmtPct(p)}</td>
                            <td>
                              <span className={`ptf-badge ${archivedOk ? "ptf-badge-pass" : "ptf-badge-fail"}`}>
                                {archivedOk ? "PASS" : "FAIL"}
                              </span>
                            </td>
                            <td>
                              <span className={`ptf-badge ${currentOk ? "ptf-badge-pass" : "ptf-badge-fail"}`}>
                                {currentOk ? "PASS" : "FAIL"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {/* Policy Guardrail Denial + Audit Timeline */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="ptf-denial-card">
                  <div style={{ fontWeight: 800 }}>
                    Hard Guardrail Denial: {denied.patch.title}
                  </div>
                  <div>{denied.evaluation.reason}</div>
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {denied.evaluation.violations.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </div>

                <div className="ptf-card-panel">
                  <div className="ptf-section-eyebrow" style={{ marginBottom: 8 }}>
                    Disjoint-Split Audit Trail
                  </div>
                  <Timeline className="ptf-timeline" aria-label="Balance audit progression">
                    <TimelineItem className="ptf-timeline-item" data-status="info">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Split 1 · Seeds 1–200 (Exploration Only)
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Localized Smuggler 89.6% Spike to Tide Ledger (+92.0% lift)
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Discovery split never reused for paired validation deltas.
                      </TimelineDescription>
                    </TimelineItem>

                    <TimelineItem className="ptf-timeline-item" data-status="denied">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Policy Check · Pre-Simulation
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Rejected Out-of-Bounds 3-Card Rewrite
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Blocked cost=0, cargo=5, and &gt;2 touched cards before any simulation ran.
                      </TimelineDescription>
                    </TimelineItem>

                    <TimelineItem className="ptf-timeline-item" data-status="failed">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Split 2 · Seeds 10001–10200 (Archived Gate Validation)
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Failed Candidate #1: Coin Refund 2 → 1 (Smuggler 76.5%)
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Failed 5/8 checks under the archived gate (42%–58% guild, 36%–64% matchup) and also fails the current 45%–55% gate.
                      </TimelineDescription>
                    </TimelineItem>

                    <TimelineItem className="ptf-timeline-item" data-status="info">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Split 3 · Seeds 20001–20200 (Archived Print Edition)
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Archived gate passed (8/8): Bonus Draw 1 → 0 (+2 Coin Refund Retained)
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Passed the older 42%–58% guild / 36%–64% matchup gate (Smuggler 90.1% → 47.1%, Merchant 30.0% → 52.9%, Dockwarden 29.9% → 50.0%), producing the historical PDF/CSV export.
                      </TimelineDescription>
                    </TimelineItem>

                    <TimelineItem className="ptf-timeline-item" data-status="failed">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Rechecks · Seeds 20001–20200, 30001–30200, 30201–30400 (Current 45%–55% Gate)
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Prior three draw-0 batches rechecked failed current 45%–55% gate
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Smuggler vs Merchant fell below 45% on all three rechecked batches: 43.25% (20001–20200), 43.5% (30001–30200), and 35.75% (30201–30400, 5/8 failed).
                      </TimelineDescription>
                    </TimelineItem>

                    <TimelineItem className="ptf-timeline-item" data-status="passed">
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTime className="ptf-mono" style={{ fontSize: "0.7rem", color: "var(--pf-ink-soft)" }}>
                        Latest Eve Trial · Seeds 30401–30600 (Current 45%–55% Gate)
                      </TimelineTime>
                      <TimelineTitle style={{ fontWeight: 750, fontSize: "0.82rem" }}>
                        Current-policy eve trial passed (8/8): Bonus Draw 1 → 0
                      </TimelineTitle>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)" }}>
                        Driver prescribed tide_ledger.draw: 1 → 0 and supplied approval; Smuggler moved 89.875% → 52.75% (1,200 matches/arm, 8/8). Live baseline stays and no new export was generated.
                      </TimelineDescription>
                    </TimelineItem>
                  </Timeline>
                </div>
              </div>
            </div>
          </TabsPanel>

          {/* TAB 3: Discovery Split (Explicitly Separated from Paired Delta) */}
          <TabsPanel value="exploration" style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="ptf-caveat-box">
              <AlertIcon size={16} />
              <div>
                <strong>Discovery Reference Only ({ex.split.label}):</strong> Exploration metrics diagnose
                candidate root causes and are <strong>never</strong> compared directly against patched
                validation metrics. Archived print edition deltas use the matched split (seeds 20001–20200);
                the latest current-policy eve trial used fresh held-out seeds 30401–30600.
              </div>
            </div>

            <div className="ptf-kpi-row">
              {archetypes.map((arch) => {
                const meta = ARCHETYPE_META[arch];
                const wr = ex.archetypeWinRates[arch];
                return (
                  <div key={arch} className="ptf-kpi-card">
                    <div className="ptf-kpi-label">
                      <span style={{ color: meta.color }}>{meta.label}</span>
                      <span className="ptf-badge">Exploration</span>
                    </div>
                    <div className="ptf-kpi-value">{fmtPct(wr.mean)}</div>
                    <div className="ptf-kpi-sub ptf-mono">
                      95% CI: {fmtPct(wr.lower95)}–{fmtPct(wr.upper95)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ overflowX: "auto" }}>
              <div className="ptf-section-eyebrow" style={{ marginBottom: 6 }}>
                Top Card-Played Win-Rate Lift (Discovery Split · Seeds 1–200)
              </div>
              <table className="ptf-table">
                <thead>
                  <tr>
                    <th>Card</th>
                    <th>Archetype</th>
                    <th>Win Rate When Played</th>
                    <th>Win-Rate Lift</th>
                    <th>Avg Turn Played</th>
                  </tr>
                </thead>
                <tbody>
                  {ex.cardLift.slice(0, 8).map((c) => (
                    <tr key={c.cardId}>
                      <td style={{ fontWeight: c.cardId === "tide_ledger" ? 800 : 600 }}>{c.cardName}</td>
                      <td>
                        <span className={`ptf-badge ${ARCHETYPE_META[c.archetype].badgeClass}`}>
                          {ARCHETYPE_META[c.archetype].shortLabel}
                        </span>
                      </td>
                      <td className="ptf-mono">{fmtPct(c.winRateWhenPlayed)}</td>
                      <td className="ptf-mono" style={{ fontWeight: 750 }}>
                        {c.winRateLift >= 0 ? "+" : ""}
                        {fmtPct(c.winRateLift)}
                      </td>
                      <td className="ptf-mono">T{c.avgTurnPlayed.toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsPanel>
        </Tabs>
      </div>
    </section>
  );
}
