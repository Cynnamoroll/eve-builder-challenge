"use client";

import React, { useMemo, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { GameCatalog, PairedValidationReport, ValidationGatePolicy } from "@/shared/contracts";
import { DEFAULT_VALIDATION_GATE } from "@/shared/contracts";
import { HarborCard } from "./HarborCard";
import { AlertIcon, DownloadIcon, LockIcon, ShieldCheckIcon } from "./icons";
import { applyPatchToCards } from "./ui-helpers";

type GatePolicyStatus = "none" | "current" | "historical" | "missing";

function classifyGatePolicy(validation: PairedValidationReport | null): GatePolicyStatus {
  if (!validation) return "none";
  const policy = validation.gate?.policy;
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

export interface DownloadSheetPanelProps {
  readonly catalog: GameCatalog | null;
  readonly validation: PairedValidationReport | null;
}

/**
 * Pure presentational Print-and-Play Revised Card Sheet Preview & Gated Export Controls.
 * Strictly blocks PDF export whenever validation failed or no validated patch exists.
 */
export function DownloadSheetPanel({ catalog, validation }: DownloadSheetPanelProps) {
  const [sheetView, setSheetView] = useState<"patched" | "guild">("patched");

  const { cards: revisedCards, patchedFieldMap } = useMemo(
    () => applyPatchToCards(catalog?.cards ?? [], validation?.patch ?? null),
    [catalog, validation],
  );

  const patchedCardIds = useMemo(
    () => new Set(validation?.patch.edits.map((e) => e.cardId) ?? []),
    [validation],
  );

  const affectedArchetypes = useMemo(() => {
    const set = new Set<string>();
    for (const c of revisedCards) {
      if (patchedCardIds.has(c.id)) set.add(c.archetype);
    }
    return set;
  }, [revisedCards, patchedCardIds]);

  const cardsToRender = useMemo(() => {
    if (revisedCards.length === 0) return [];
    if (sheetView === "patched" && patchedCardIds.size > 0) {
      // Show 2 print copies of each patched card (matching Harbor Guild's 2x deck rule)
      const list = [];
      for (const c of revisedCards) {
        if (patchedCardIds.has(c.id)) {
          list.push({ card: c, key: `${c.id}-copy-1`, copyBadge: "Copy 1/2" });
          list.push({ card: c, key: `${c.id}-copy-2`, copyBadge: "Copy 2/2" });
        }
      }
      return list;
    }
    return revisedCards
      .filter((c) => affectedArchetypes.size === 0 || affectedArchetypes.has(c.archetype))
      .map((c) => ({ card: c, key: c.id, copyBadge: `${c.copies}× Deck` }));
  }, [revisedCards, sheetView, patchedCardIds, affectedArchetypes]);

  const policyStatus = classifyGatePolicy(validation);
  const isNonCurrentPolicy = policyStatus === "historical" || policyStatus === "missing";
  const gatePassed = Boolean(validation?.gate?.passed && validation.gate.exportAllowed);
  const hasArtifacts = Boolean(validation?.artifacts);
  const currentExportVerified = Boolean(policyStatus === "current" && gatePassed && hasArtifacts);
  const archivedReadOnlyAvailable = Boolean(isNonCurrentPolicy && gatePassed && hasArtifacts);
  const exportState = currentExportVerified
    ? "verified_current"
    : archivedReadOnlyAvailable
      ? "archived_readonly"
      : "blocked";
  const currentBandLabel = `${Math.round(DEFAULT_VALIDATION_GATE.minArchetypeWinRate * 100)}%–${Math.round(DEFAULT_VALIDATION_GATE.maxArchetypeWinRate * 100)}%`;

  return (
    <section
      id="download-sheet"
      data-testid="download-sheet"
      className="ptf-section"
      aria-label="Printable Revised Card Sheet and Export Downloads"
    >
      <div className="ptf-section-header ptf-no-print">
        <div className="ptf-section-title-row">
          <div>
            <div className="ptf-section-eyebrow">Step 3 · Tangible Print-and-Play Deliverable</div>
            <h2 className="ptf-section-title">Revised Card Sheet &amp; Telemetry Exports</h2>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <SegmentedControl
            aria-label="Print sheet card scope"
            value={sheetView}
            onValueChange={(v) => {
              if (v === "patched" || v === "guild") setSheetView(v);
            }}
            className="ptf-seg"
          >
            <SegmentedControlIndicator className="ptf-seg-indicator" />
            <SegmentedControlItem value="patched" className="ptf-seg-item">
              Patched Cards (2×)
            </SegmentedControlItem>
            <SegmentedControlItem value="guild" className="ptf-seg-item">
              Full Guild Sheet
            </SegmentedControlItem>
          </SegmentedControl>

          <span
            data-testid="export-status-badge"
            className={`ptf-badge ${
              currentExportVerified
                ? "ptf-badge-pass"
                : archivedReadOnlyAvailable || (isNonCurrentPolicy && gatePassed)
                  ? "ptf-badge-warn"
                  : "ptf-badge-fail"
            }`}
          >
            {currentExportVerified ? (
              <>
                <ShieldCheckIcon size={13} /> Export Verified (Current)
              </>
            ) : archivedReadOnlyAvailable ? (
              <>
                <AlertIcon size={12} /> Archived Read-Only · Not Verified Current
              </>
            ) : isNonCurrentPolicy && gatePassed ? (
              <>
                <LockIcon size={12} /> New Export Blocked · Not Verified Current
              </>
            ) : (
              <>
                <LockIcon size={12} /> PDF Locked
              </>
            )}
          </span>
        </div>
      </div>

      <div className="ptf-section-body">
        {/* Export Action Row */}
        <div
          className="ptf-no-print"
          data-testid="export-action-row"
          data-export-state={exportState}
          data-policy-status={policyStatus}
          data-gate-outcome={validation ? (gatePassed ? "passed" : "failed") : "none"}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            padding: "10px 12px",
            borderRadius: 8,
            background: archivedReadOnlyAvailable ? "var(--pf-warn-tint)" : "var(--pf-paper-soft)",
            border: archivedReadOnlyAvailable ? "1px solid #ebc08d" : "1px solid var(--pf-rule)",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--pf-ink-soft)" }}>
            {currentExportVerified && validation?.artifacts ? (
              <>
                <strong style={{ color: "var(--pf-pass)" }}>
                  ✓ Verified Print-and-Play Ready (Current {currentBandLabel} Policy):
                </strong>{" "}
                <span className="ptf-mono">{validation.artifacts.pdfFilename}</span> · Storage:{" "}
                <span className="ptf-mono">{validation.artifacts.storage}</span>
              </>
            ) : archivedReadOnlyAvailable && validation?.artifacts ? (
              <>
                <strong style={{ color: "var(--pf-warn)" }}>
                  Archived Read-Only Download · Never Verified Current ({currentBandLabel} Gate):
                </strong>{" "}
                <span className="ptf-mono">{validation.artifacts.pdfFilename}</span> · Storage:{" "}
                <span className="ptf-mono">{validation.artifacts.storage}</span> (read-only). Recorded outcome
                passed under{" "}
                {policyStatus === "missing"
                  ? "missing threshold policy metadata"
                  : `archived policy (${formatPolicyBand(validation.gate.policy)})`}
                ; generating new validated exports from this report is blocked.
              </>
            ) : isNonCurrentPolicy && gatePassed ? (
              <>
                <strong style={{ color: "var(--pf-warn)" }}>
                  New Export Blocked · Never Verified Current ({currentBandLabel} Gate):
                </strong>{" "}
                Recorded outcome passed under{" "}
                {policyStatus === "missing"
                  ? "missing threshold policy metadata"
                  : `archived policy (${formatPolicyBand(validation!.gate.policy)})`}
                , with no archived file attached. Re-run paired validation under the current policy to generate
                new artifacts.
              </>
            ) : validation && !gatePassed ? (
              isNonCurrentPolicy ? (
                <>
                  <strong style={{ color: "var(--pf-fail)" }}>
                    ✕ PDF Export Blocked (Recorded Outcome: Failed ·{" "}
                    {policyStatus === "missing" ? "Missing Policy" : "Archived Policy"}):
                  </strong>{" "}
                  This patch failed its recorded validation gate and was never verified under the current{" "}
                  {currentBandLabel} policy.
                </>
              ) : (
                <>
                  <strong style={{ color: "var(--pf-fail)" }}>✕ PDF Export Blocked:</strong> This patch failed the
                  current validation gate and cannot be published as a revised card sheet.
                </>
              )
            ) : policyStatus === "current" && gatePassed ? (
              <>
                Validation passed the current {currentBandLabel} gate, but no generated export artifacts are
                attached yet.
              </>
            ) : (
              <>Approve and pass paired validation on a disjoint seed split to unlock the print-and-play PDF.</>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {currentExportVerified && validation?.artifacts ? (
              <>
                <a
                  href={validation.artifacts.pdfUrl}
                  download={validation.artifacts.pdfFilename}
                  className="ptf-btn ptf-btn-approve"
                >
                  <DownloadIcon /> Download Card Sheet (PDF)
                </a>
                <a
                  href={validation.artifacts.csvUrl}
                  download={validation.artifacts.csvFilename}
                  className="ptf-btn"
                >
                  <DownloadIcon /> Paired Telemetry (CSV)
                </a>
                <Button className="ptf-btn" onClick={() => window.print()}>
                  Print Sheet
                </Button>
              </>
            ) : archivedReadOnlyAvailable && validation?.artifacts ? (
              <>
                <a
                  href={validation.artifacts.pdfUrl}
                  download={validation.artifacts.pdfFilename}
                  className="ptf-btn"
                >
                  <DownloadIcon /> Download Archived PDF (Read-Only)
                </a>
                <a
                  href={validation.artifacts.csvUrl}
                  download={validation.artifacts.csvFilename}
                  className="ptf-btn"
                >
                  <DownloadIcon /> Archived Telemetry (CSV)
                </a>
                <Button className="ptf-btn" onClick={() => window.print()}>
                  Print Archived Sheet
                </Button>
              </>
            ) : (
              <>
                <Button className="ptf-btn" disabled={true}>
                  <LockIcon size={13} /> Download Card Sheet (PDF Locked)
                </Button>
                <Button className="ptf-btn" disabled={true}>
                  <LockIcon size={13} /> Telemetry (CSV Locked)
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Crisp Print-and-Play Card Sheet Preview */}
        {cardsToRender.length > 0 ? (
          <div className="ptf-print-sheet" aria-label="Print and play card sheet preview">
            {cardsToRender.map((item) => (
              <HarborCard
                key={item.key}
                card={item.card}
                variant="print"
                patchedFields={patchedFieldMap.get(item.card.id)}
                stepBadge={item.copyBadge}
              />
            ))}
          </div>
        ) : (
          <div className="ptf-empty-box">
            <span>Loading Harbor Guild card catalog…</span>
          </div>
        )}
      </div>
    </section>
  );
}
