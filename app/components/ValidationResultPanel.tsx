"use client";

import React from "react";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type {
  ArchetypeId,
  GameCatalog,
  PairedValidationReport,
  ValidationGatePolicy,
} from "@/shared/contracts";
import { DEFAULT_VALIDATION_GATE } from "@/shared/contracts";
import { AlertIcon, LockIcon, ShieldCheckIcon } from "./icons";
import { ARCHETYPE_META, FIELD_LABELS, clampPct, fmtDeltaPp, fmtPct } from "./ui-helpers";

type GatePolicyStatus = "none" | "current" | "historical" | "missing";

function classifyGatePolicy(report: PairedValidationReport | null): GatePolicyStatus {
  if (!report) return "none";
  const policy = report.gate?.policy;
  if (
    !policy ||
    typeof policy !== "object" ||
    typeof policy.minArchetypeWinRate !== "number" ||
    !Number.isFinite(policy.minArchetypeWinRate) ||
    typeof policy.maxArchetypeWinRate !== "number" ||
    !Number.isFinite(policy.maxArchetypeWinRate) ||
    typeof policy.minMatchupWinRate !== "number" ||
    !Number.isFinite(policy.minMatchupWinRate) ||
    typeof policy.maxMatchupWinRate !== "number" ||
    !Number.isFinite(policy.maxMatchupWinRate) ||
    typeof policy.maxStalemateRate !== "number" ||
    !Number.isFinite(policy.maxStalemateRate) ||
    typeof policy.maxStalemateIncrease !== "number" ||
    !Number.isFinite(policy.maxStalemateIncrease)
  ) {
    return "missing";
  }
  const isCurrent =
    policy.minArchetypeWinRate === DEFAULT_VALIDATION_GATE.minArchetypeWinRate &&
    policy.maxArchetypeWinRate === DEFAULT_VALIDATION_GATE.maxArchetypeWinRate &&
    policy.minMatchupWinRate === DEFAULT_VALIDATION_GATE.minMatchupWinRate &&
    policy.maxMatchupWinRate === DEFAULT_VALIDATION_GATE.maxMatchupWinRate &&
    policy.maxStalemateRate === DEFAULT_VALIDATION_GATE.maxStalemateRate &&
    policy.maxStalemateIncrease === DEFAULT_VALIDATION_GATE.maxStalemateIncrease;
  return isCurrent ? "current" : "historical";
}

function formatPolicyBand(policy: ValidationGatePolicy): string {
  const pct = (value: number) => `${Math.round(value * 100)}%`;
  return `guild ${pct(policy.minArchetypeWinRate)}–${pct(policy.maxArchetypeWinRate)}, matchup ${pct(policy.minMatchupWinRate)}–${pct(policy.maxMatchupWinRate)}`;
}

export interface ValidationResultPanelProps {
  readonly catalog: GameCatalog | null;
  readonly validation: PairedValidationReport | null;
  readonly failedDemoValidation?: PairedValidationReport | null;
  readonly showingFailedDemo?: boolean;
  readonly onToggleFailedDemo?: (showFailed: boolean) => void;
}

const ARCHETYPES: readonly ArchetypeId[] = ["smuggler", "merchant", "dockwarden"];

/**
 * Pure presentational Paired Before-vs-After Validation Comparison panel.
 * Strictly compares `validation.baseline` vs `validation.patched` on the IDENTICAL validation split
 * and renders both on the exact same 0%-100% scale with direct percentage-point (pp) changes.
 */
export function ValidationResultPanel({
  catalog,
  validation,
  failedDemoValidation,
  showingFailedDemo = false,
  onToggleFailedDemo,
}: ValidationResultPanelProps) {
  const report = showingFailedDemo && failedDemoValidation ? failedDemoValidation : validation;
  const policyStatus = classifyGatePolicy(report);
  const isNonCurrentPolicy = policyStatus === "historical" || policyStatus === "missing";
  const recordedPassed = Boolean(report?.gate?.passed);
  const currentExportUnlocked = Boolean(
    report && policyStatus === "current" && report.gate.passed && report.gate.exportAllowed,
  );
  const currentBandLabel = `${Math.round(DEFAULT_VALIDATION_GATE.minArchetypeWinRate * 100)}%–${Math.round(DEFAULT_VALIDATION_GATE.maxArchetypeWinRate * 100)}%`;
  const bandMin = (report?.gate?.policy?.minMatchupWinRate ?? DEFAULT_VALIDATION_GATE.minMatchupWinRate) * 100;
  const bandMax = (report?.gate?.policy?.maxMatchupWinRate ?? DEFAULT_VALIDATION_GATE.maxMatchupWinRate) * 100;

  return (
    <section
      id="validation-result"
      data-testid="validation-result"
      className="ptf-section"
      aria-label="Paired Before vs After Validation Results"
    >
      <div className="ptf-section-header">
        <div className="ptf-section-title-row">
          <div>
            <div className="ptf-section-eyebrow">Step 2 · Identical-Seed Paired Validation</div>
            <h2 className="ptf-section-title">Before vs. After Paired Delta (Same Scale, Same Split)</h2>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {failedDemoValidation && validation && onToggleFailedDemo ? (
            <SegmentedControl
              aria-label="Compare passing vs failed patch run"
              value={showingFailedDemo ? "failed" : "passed"}
              onValueChange={(val) => onToggleFailedDemo(val === "failed")}
              className="ptf-seg"
            >
              <SegmentedControlIndicator className="ptf-seg-indicator" />
              <SegmentedControlItem value="passed" className="ptf-seg-item">
                Draw 1→0 (recorded)
              </SegmentedControlItem>
              <SegmentedControlItem value="failed" className="ptf-seg-item">
                ✕ Refund 2→1 (Fail)
              </SegmentedControlItem>
            </SegmentedControl>
          ) : null}

          {report ? (
            <>
              {isNonCurrentPolicy ? (
                <span className="ptf-badge ptf-badge-warn" data-testid="validation-policy-status">
                  <AlertIcon size={12} />{" "}
                  {policyStatus === "missing"
                    ? "Missing Policy · Not Verified Current"
                    : "Historical Policy · Not Verified Current"}
                </span>
              ) : null}
              <span className="ptf-badge ptf-badge-teal ptf-mono">{report.split.label}</span>
            </>
          ) : (
            <span className="ptf-badge">Awaiting Approved Patch</span>
          )}
        </div>
      </div>

      <div className="ptf-section-body">
        {!report ? (
          <div className="ptf-empty-box">
            <strong style={{ color: "var(--pf-ink)", fontSize: "0.95rem" }}>
              No paired validation run yet
            </strong>
            <span style={{ maxWidth: 480, fontSize: "0.82rem" }}>
              Approve a policy-compliant numeric patch in the Patch Review rail to evaluate{" "}
              <strong>both unpatched and patched rules</strong> on the identical disjoint validation seeds
              (10001–10200).
            </span>
          </div>
        ) : (
          <>
            {/* Explicit Reused Validation Split Warning */}
            {report.split.reusedValidationSplit ? (
              <div className="ptf-reused-warning" role="alert">
                <AlertIcon size={16} />
                <span>
                  REUSED VALIDATION SPLIT (NOT FRESH):{" "}
                  {report.split.reusedWarning ??
                    "These validation seeds were previously evaluated. Use Fresh Retune Split (20001–20200) for independent confirmation."}
                </span>
              </div>
            ) : null}

            {/* Gate Verdict Banner (Non-Color-Only: Icon + Distinct Policy Status & Outcome Labels) */}
            <div
              className="ptf-gate-banner"
              data-testid="validation-gate-banner"
              data-policy-status={policyStatus}
              data-outcome={recordedPassed ? "passed" : "failed"}
              data-passed={currentExportUnlocked ? "true" : !recordedPassed ? "false" : undefined}
              style={
                isNonCurrentPolicy && recordedPassed
                  ? {
                      background: "var(--pf-warn-tint)",
                      borderColor: "#ebc08d",
                      color: "#7a3c03",
                    }
                  : undefined
              }
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {currentExportUnlocked ? (
                  <ShieldCheckIcon size={20} />
                ) : isNonCurrentPolicy && recordedPassed ? (
                  <AlertIcon size={20} />
                ) : (
                  <LockIcon size={20} />
                )}
                <div>
                  {isNonCurrentPolicy ? (
                    <div
                      style={{
                        fontSize: "0.7rem",
                        fontWeight: 800,
                        letterSpacing: "0.04em",
                        textTransform: "uppercase",
                        marginBottom: 2,
                      }}
                    >
                      {policyStatus === "missing"
                        ? `MISSING THRESHOLD POLICY · NEVER VERIFIED CURRENT (${currentBandLabel} GATE)`
                        : `HISTORICAL THRESHOLD POLICY · NEVER VERIFIED CURRENT (${currentBandLabel} GATE)`}
                    </div>
                  ) : null}
                  <div style={{ fontWeight: 800, fontSize: "0.92rem" }}>
                    {isNonCurrentPolicy
                      ? recordedPassed
                        ? "RECORDED OUTCOME: PASSED (ARCHIVED POLICY) — NEW EXPORT BLOCKED"
                        : "RECORDED OUTCOME: FAILED (ARCHIVED POLICY) — PDF EXPORT BLOCKED"
                      : currentExportUnlocked
                        ? "VALIDATION PASSED ✓ — PRINT-AND-PLAY EXPORT UNLOCKED"
                        : "VALIDATION FAILED ✕ — PDF EXPORT BLOCKED"}
                  </div>
                  <div style={{ fontSize: "0.78rem", opacity: 0.92 }}>
                    {policyStatus === "historical"
                      ? `Evaluated under archived policy (${formatPolicyBand(report.gate.policy)}); current gate requires ${currentBandLabel} for every guild and matchup. ${report.gate.summary}`
                      : policyStatus === "missing"
                        ? `Threshold policy metadata is missing; cannot verify against the current ${currentBandLabel} gate. ${report.gate.summary}`
                        : report.gate.summary}
                  </div>
                </div>
              </div>

              <div className="ptf-mono" style={{ textAlign: "right", fontSize: "0.75rem", fontWeight: 750 }}>
                {report.patch.edits.map((e) => {
                  const cardName = catalog?.cards.find((c) => c.id === e.cardId)?.name ?? e.cardId;
                  return (
                    <div key={`${e.cardId}-${e.field}`}>
                      {cardName} · {FIELD_LABELS[e.field]}: {e.from} → {e.to}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Guild Overall Before -> After KPI Strip (Same Validation Split!) */}
            <div className="ptf-kpi-row">
              {ARCHETYPES.map((arch) => {
                const before = report.baseline.archetypeWinRates[arch];
                const after = report.patched.archetypeWinRates[arch];
                const delta = report.archetypeDeltas[arch];
                const meta = ARCHETYPE_META[arch];
                const minArch = report.gate?.policy?.minArchetypeWinRate;
                const maxArch = report.gate?.policy?.maxArchetypeWinRate;
                const inBand =
                  policyStatus !== "missing" &&
                  typeof minArch === "number" &&
                  typeof maxArch === "number" &&
                  after.mean >= minArch &&
                  after.mean <= maxArch;
                const arrow = delta.mean > 0.0005 ? "↑" : delta.mean < -0.0005 ? "↓" : "→";
                const bandBadgeClass =
                  policyStatus === "missing"
                    ? "ptf-badge-warn"
                    : inBand
                      ? policyStatus === "historical"
                        ? "ptf-badge-warn"
                        : "ptf-badge-pass"
                      : "ptf-badge-fail";
                const bandBadgeLabel =
                  policyStatus === "missing"
                    ? "Policy Missing"
                    : policyStatus === "historical"
                      ? inBand
                        ? "In Archived Band"
                        : "✕ Out of Archived Band"
                      : inBand
                        ? "✓ In Band"
                        : "✕ Out of Band";
                return (
                  <div key={arch} className="ptf-kpi-card">
                    <div className="ptf-kpi-label">
                      <span>{meta.label}</span>
                      <span className={`ptf-badge ${bandBadgeClass}`}>{bandBadgeLabel}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                      <span className="ptf-mono" style={{ fontSize: "0.86rem", color: "var(--pf-ink-soft)", textDecoration: "line-through" }}>
                        {fmtPct(before.mean)}
                      </span>
                      <span style={{ color: "var(--pf-ink-soft)" }}>→</span>
                      <span className="ptf-kpi-value" style={{ color: meta.color }}>
                        {fmtPct(after.mean)}
                      </span>
                    </div>
                    <div className="ptf-kpi-sub ptf-mono">
                      <strong>
                        {arrow} {fmtDeltaPp(delta.mean)}
                      </strong>{" "}
                      (95% CI [{fmtDeltaPp(delta.lower95)}, {fmtDeltaPp(delta.upper95)}])
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Same-Scale (0%–100%) Paired Matchup Before vs After Comparison */}
            <div className="ptf-matchup-list">
              {report.matchupDeltas.map((md) => {
                const aMeta = ARCHETYPE_META[md.deckA];
                const bMeta = ARCHETYPE_META[md.deckB];
                const beforePos = clampPct(md.baselineWinRate);
                const afterPos = clampPct(md.patchedWinRate);
                const arrow = md.delta > 0.0005 ? "↑" : md.delta < -0.0005 ? "↓" : "→";

                return (
                  <div key={`${md.deckA}-${md.deckB}`} className="ptf-matchup-row">
                    <div>
                      <div style={{ fontWeight: 750, fontSize: "0.84rem" }}>
                        <span style={{ color: aMeta.color }}>{aMeta.shortLabel}</span>{" "}
                        <span style={{ color: "var(--pf-ink-soft)", fontWeight: 500 }}>vs</span>{" "}
                        <span style={{ color: bMeta.color }}>{bMeta.shortLabel}</span>
                      </div>
                      <div className="ptf-mono" style={{ fontSize: "0.72rem", color: "var(--pf-ink-soft)" }}>
                        Med Turn {md.baselineMedianTurn.toFixed(1)} → <strong>{md.patchedMedianTurn.toFixed(1)}</strong>
                      </div>
                      <div className="ptf-mono" style={{ fontSize: "0.71rem", color: "var(--pf-ink-soft)" }}>
                        Stalemate {fmtPct(md.baselineStalemateRate)} → {fmtPct(md.patchedStalemateRate)}
                      </div>
                    </div>

                    {/* Aligned Dual Track on Exact Same 0%-100% Scale */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span className="ptf-mono" style={{ width: 46, fontSize: "0.66rem", fontWeight: 700, color: "var(--pf-ink-soft)" }}>
                          BEFORE
                        </span>
                        <div className="ptf-ci-track" style={{ flex: 1, height: 15 }}>
                          <div className="ptf-ci-band" style={{ left: `${bandMin}%`, width: `${bandMax - bandMin}%` }} />
                          <div className="ptf-ci-midline" />
                          <div
                            style={{
                              position: "absolute",
                              left: 0,
                              top: 3,
                              bottom: 3,
                              width: `${beforePos}%`,
                              background: "rgba(92, 106, 118, 0.35)",
                              borderRadius: "0 3px 3px 0",
                            }}
                          />
                          <div
                            className="ptf-ci-dot"
                            style={{
                              left: `${beforePos}%`,
                              width: 9,
                              height: 9,
                              background: "#fff",
                              border: "2px solid #495763",
                            }}
                          />
                        </div>
                        <span className="ptf-mono" style={{ width: 46, textAlign: "right", fontSize: "0.73rem", color: "var(--pf-ink-soft)" }}>
                          {fmtPct(md.baselineWinRate)}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span className="ptf-mono" style={{ width: 46, fontSize: "0.66rem", fontWeight: 800, color: "var(--pf-ink)" }}>
                          AFTER
                        </span>
                        <div className="ptf-ci-track" style={{ flex: 1, height: 15 }}>
                          <div className="ptf-ci-band" style={{ left: `${bandMin}%`, width: `${bandMax - bandMin}%` }} />
                          <div className="ptf-ci-midline" />
                          <div
                            style={{
                              position: "absolute",
                              left: 0,
                              top: 3,
                              bottom: 3,
                              width: `${afterPos}%`,
                              background: aMeta.color,
                              opacity: 0.78,
                              borderRadius: "0 3px 3px 0",
                            }}
                          />
                          <div
                            className="ptf-ci-dot"
                            style={{ left: `${afterPos}%`, width: 10, height: 10, background: aMeta.color }}
                          />
                        </div>
                        <span className="ptf-mono" style={{ width: 46, textAlign: "right", fontSize: "0.75rem", fontWeight: 800 }}>
                          {fmtPct(md.patchedWinRate)}
                        </span>
                      </div>
                    </div>

                    {/* Direct Percentage-Point Delta + Paired Bootstrap 95% CI */}
                    <div className="ptf-mono" style={{ textAlign: "right" }}>
                      <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "var(--pf-ink)" }}>
                        {arrow} {fmtDeltaPp(md.delta)}
                      </div>
                      <div style={{ fontSize: "0.69rem", color: "var(--pf-ink-soft)" }}>
                        CI [{fmtDeltaPp(md.deltaCI.lower95)}, {fmtDeltaPp(md.deltaCI.upper95)}]
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Per-Criterion Validation Gate Table */}
            <div style={{ border: "1px solid var(--pf-rule)", borderRadius: 8, overflow: "hidden" }}>
              <table className="ptf-table">
                <thead>
                  <tr>
                    <th>Gate Criterion (Bot Policies Only)</th>
                    <th>Observed</th>
                    <th>{isNonCurrentPolicy ? "Archived Gate Threshold" : "Gate Threshold"}</th>
                    <th>{isNonCurrentPolicy ? "Recorded Outcome" : "Result"}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.gate.checks.map((chk) => (
                    <tr key={chk.id}>
                      <td style={{ fontWeight: 650 }}>{chk.label}</td>
                      <td className="ptf-mono">{chk.observed}</td>
                      <td className="ptf-mono" style={{ color: "var(--pf-ink-soft)" }}>{chk.threshold}</td>
                      <td>
                        <span
                          className={`ptf-badge ${
                            chk.passed
                              ? isNonCurrentPolicy
                                ? "ptf-badge-warn"
                                : "ptf-badge-pass"
                              : "ptf-badge-fail"
                          }`}
                        >
                          {chk.passed
                            ? isNonCurrentPolicy
                              ? "Recorded Pass"
                              : "✓ PASS"
                            : isNonCurrentPolicy
                              ? "✕ Recorded Fail"
                              : "✕ FAIL"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
