"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  Timeline,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTime,
  TimelineTitle,
} from "@ui-sdk/react/timeline";
import type { EveMessage } from "eve/react";
import type {
  BalancePatch,
  EditableNumericField,
  GameCatalog,
  LabRuntimeStatus,
  PairedValidationReport,
  PatchPolicyEvaluation,
  PatchRevisionRecord,
  PendingApprovalCardData,
} from "@/shared/contracts";
import { PATCH_POLICY_LIMITS } from "@/shared/contracts";
import { AlertIcon, LockIcon, ShieldCheckIcon } from "./icons";
import { ARCHETYPE_META, FIELD_LABELS } from "./ui-helpers";
import { StudyMessage } from "./StudyMessage";
import { StudyTicket } from "./StudyTicket";

export interface PatchReviewRailProps {
  readonly status: LabRuntimeStatus | null;
  readonly catalog: GameCatalog | null;
  readonly mode: "live" | "recorded_replay";
  readonly busyAction: string | null;
  readonly agentStatus: string;
  readonly agentMessages: readonly EveMessage[];
  readonly agentError: Error | null;
  readonly pendingApprovals: readonly PendingApprovalCardData[];
  readonly revisions: readonly PatchRevisionRecord[];
  readonly deniedPatchDemo?: {
    readonly patch: BalancePatch;
    readonly evaluation: PatchPolicyEvaluation;
  } | null;
  readonly activeValidation: PairedValidationReport | null;
  readonly onSendAgentPrompt: (text: string) => Promise<void>;
  readonly onApproveInteraction: (interactionId: string, optionId?: string) => Promise<void>;
  readonly onDenyInteraction: (interactionId: string, optionId?: string) => Promise<void>;
  readonly onCancelAgent: () => Promise<void>;
  readonly onCheckPatchPolicy: (patch: BalancePatch) => Promise<PatchPolicyEvaluation>;
  readonly onRunPairedValidation: (opts: {
    patch: BalancePatch;
    splitKind?: "validation" | "retune_validation";
    allowReuseSplit?: boolean;
  }) => Promise<PairedValidationReport | null>;
}

const EDITABLE_FIELDS: readonly EditableNumericField[] = [
  "draw",
  "coinRefund",
  "cost",
  "cargo",
  "triggersPerTurn",
  "comboBonus",
  "coinGain",
  "taxCoin",
];

function getCardFieldValue(
  catalog: GameCatalog | null,
  cardId: string,
  field: EditableNumericField,
): number {
  const card = catalog?.cards.find((c) => c.id === cardId);
  if (!card) return 0;
  const val = (card as unknown as Record<string, number | undefined>)[field];
  return typeof val === "number" ? val : 0;
}

function renderMessageText(message: EveMessage): string {
  return message.parts
    .filter((p): p is Extract<typeof p, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
}

function renderToolParts(message: EveMessage) {
  return message.parts.filter(
    (p): p is Extract<typeof p, { type: "tool" }> => p.type === "tool",
  );
}

export function PatchReviewRail({
  status,
  catalog,
  mode,
  busyAction,
  agentStatus,
  agentMessages,
  agentError,
  pendingApprovals,
  revisions,
  deniedPatchDemo,
  activeValidation,
  onSendAgentPrompt,
  onApproveInteraction,
  onDenyInteraction,
  onCancelAgent,
  onCheckPatchPolicy,
  onRunPairedValidation,
}: PatchReviewRailProps) {
  const [activeTab, setActiveTab] = useState<string>("review");
  const [promptText, setPromptText] = useState<string>("");

  // Policy & One-Number Patch Sandbox state (defaults to verified Tide Ledger draw: 1 -> 0)
  const [selectedCardId, setSelectedCardId] = useState<string>("tide_ledger");
  const [selectedField, setSelectedField] = useState<EditableNumericField>("draw");
  const [targetValue, setTargetValue] = useState<number>(0);
  const [splitKind, setSplitKind] = useState<"validation" | "retune_validation">("validation");
  const [allowReuseSplit, setAllowReuseSplit] = useState<boolean>(false);
  const [lastPolicyEval, setLastPolicyEval] = useState<{
    patch: BalancePatch;
    evaluation: PatchPolicyEvaluation;
  } | null>(null);

  // Keep sandbox target sensible when user picks a different card/field
  const currentCardValue = useMemo(
    () => getCardFieldValue(catalog, selectedCardId, selectedField),
    [catalog, selectedCardId, selectedField],
  );

  useEffect(() => {
    if (deniedPatchDemo && !lastPolicyEval) {
      setLastPolicyEval(deniedPatchDemo);
    }
  }, [deniedPatchDemo, lastPolicyEval]);

  const currentCard = catalog?.cards.find((c) => c.id === selectedCardId);
  const fieldBounds = PATCH_POLICY_LIMITS.fieldBounds[selectedField];

  const draftPatch: BalancePatch = useMemo(
    () => ({
      patchId: `patch-${selectedCardId}-${selectedField}-${targetValue}`,
      title: `Adjust ${currentCard?.name ?? selectedCardId} ${FIELD_LABELS[selectedField]} (${currentCardValue} → ${targetValue})`,
      rationale:
        selectedCardId === "tide_ledger" && selectedField === "draw" && targetValue === 0
          ? "Remove Tide Ledger bonus draw (+1 → 0) while preserving its +2 Coin refund so Contraband turns stop refilling the hand indefinitely."
          : `Constrained single-number adjustment on ${currentCard?.name ?? selectedCardId} (${FIELD_LABELS[selectedField]}: ${currentCardValue} → ${targetValue}).`,
      edits: [
        {
          cardId: selectedCardId,
          field: selectedField,
          from: currentCardValue,
          to: targetValue,
        },
      ],
    }),
    [selectedCardId, selectedField, targetValue, currentCard?.name, currentCardValue],
  );

  const handleCheckIllegalGuardrail = async () => {
    const illegalPatch: BalancePatch = {
      patchId: "guardrail-check-illegal",
      title: "Out-of-Bounds Multi-Card Rewrite (Policy Denial Check)",
      rationale: "Intentionally violates cost bound (0), cargo bound (5), and 2-card maximum.",
      edits: [
        { cardId: "tide_ledger", field: "cost", from: 2, to: 0 },
        { cardId: "bribe_dockmaster", field: "cargo", from: 1, to: 5 },
        { cardId: "night_skiff", field: "cost", from: 3, to: 1 },
      ],
    };
    const evaluation = await onCheckPatchPolicy(illegalPatch);
    setLastPolicyEval({ patch: illegalPatch, evaluation });
  };

  const handleCheckDraftPatch = async () => {
    const evaluation = await onCheckPatchPolicy(draftPatch);
    setLastPolicyEval({ patch: draftPatch, evaluation });
  };

  const handleSubmitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setPromptText("");
    await onSendAgentPrompt(trimmed);
  };

  const activeApproval = pendingApprovals[0] ?? null;
  const isBusy = busyAction !== null || agentStatus === "busy" || agentStatus === "resuming";

  return (
    <aside
      id="patch-review"
      data-testid="patch-review"
      className="ptf-rail-column"
      aria-label="eve Patch Review and Human-in-the-Loop Approval"
    >
      <div className="ptf-rail-card">
        <Tabs value={activeTab} onValueChange={(v) => v && setActiveTab(v)} style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
          <div className="ptf-section-header" style={{ padding: "9px 12px" }}>
            <div style={{ minWidth: 0 }}>
              <div className="ptf-section-eyebrow">PlaytestForge · Designer’s desk</div>
              <h2 className="ptf-section-title" style={{ fontSize: "0.98rem" }}>
                Review a rule change
              </h2>
            </div>

            <TabsList aria-label="Patch review sections" className="ptf-tabs-list">
              <TabsTab value="review" className="ptf-tabs-tab">
                Review
              </TabsTab>
              <TabsTab value="sandbox" className="ptf-tabs-tab">
                Harbor sandbox
              </TabsTab>
              <TabsTab value="history" className="ptf-tabs-tab">
                Harbor log ({revisions.length})
              </TabsTab>
            </TabsList>
          </div>

          {/* TAB 1: Active HITL Approval, Guardrail Rejection & Live eve Agent Stream */}
          <TabsPanel value="review" className="ptf-rail-scroll">
            {/* Truthful Runtime Model / Mode Status */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
              <span className={`ptf-badge ${activeApproval ? "ptf-badge-warn" : status?.liveAgentAvailable ? "ptf-badge-pass" : "ptf-badge-teal"}`}>
                {activeApproval
                  ? "Waiting for your decision"
                  : mode === "recorded_replay"
                    ? "Recorded Simulator Replay"
                    : status?.liveAgentAvailable
                      ? `Live eve · ${status.liveModelLabel}`
                      : "Local Simulator Mode"}
              </span>
              {agentStatus === "busy" ? (
                <Button className="ptf-btn ptf-btn-sm ptf-btn-danger" onClick={() => void onCancelAgent()}>
                  Cancel
                </Button>
              ) : null}
            </div>

            {/* 1) ACTIVE DURABLE HITL APPROVAL CARD (from eve openInteractions) */}
            {activeApproval ? (
              <div className="ptf-diff-card" data-testid="hitl-approval-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <span className="ptf-badge ptf-badge-warn">
                    <LockIcon size={12} /> Your approval is required
                  </span>
                  <span className="ptf-mono" style={{ fontSize: "0.7rem", color: "#6b3b06" }}>
                    {activeApproval.toolName}
                  </span>
                </div>

                <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--pf-ink)", whiteSpace:"pre-wrap", overflowWrap:"anywhere" }}>
                  {activeApproval.patch?.title ?? activeApproval.prompt}
                </div>

                {activeApproval.diffPreview.map((d) => {
                  const bounds = PATCH_POLICY_LIMITS.fieldBounds[d.field];
                  return (
                    <div key={`${d.cardId}-${d.field}`} className="ptf-diff-row">
                      <div>
                        <div style={{ fontWeight: 750, fontSize: "0.82rem" }}>{d.cardName}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--pf-ink-soft)" }}>
                          {FIELD_LABELS[d.field]} · Bounds [{bounds.min}..{bounds.max}]
                        </div>
                      </div>
                      <div className="ptf-diff-numbers">
                        <span className="ptf-diff-old">{d.from}</span>
                        <span>→</span>
                        <span className="ptf-diff-new">{d.to}</span>
                      </div>
                    </div>
                  );
                })}

                {activeApproval.patch?.rationale ? (
                  <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--pf-ink-soft)", lineHeight: 1.4 }}>
                    {activeApproval.patch.rationale}
                  </p>
                ) : null}

                <div style={{ display: "flex", gap: 8 }}>
                  <Button
                    className="ptf-btn ptf-btn-approve"
                    style={{ flex: 1 }}
                    disabled={agentStatus === "resuming"}
                    onClick={() => void onApproveInteraction(activeApproval.interactionId, activeApproval.options[0]?.id)}
                  >
                    <ShieldCheckIcon size={14} /> Approve this request
                  </Button>
                  <Button
                    className="ptf-btn ptf-btn-danger"
                    style={{ flex: 1 }}
                    disabled={agentStatus === "resuming"}
                    onClick={() => void onDenyInteraction(activeApproval.interactionId, activeApproval.options[1]?.id)}
                  >
                    ✕ Reject
                  </Button>
                </div>
              </div>
            ) : null}

            {/* 3) REAL EVE AGENT TRANSCRIPT & TOOL STATES (zero fake progress) */}
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              <div className="ptf-section-eyebrow">Correspondence with eve</div>
              {agentError ? (
                <div className="ptf-denial-card">
                  <strong>Agent error:</strong> {agentError.message}
                </div>
              ) : null}

              {agentMessages.length === 0 ? (
                <div className="ptf-chat-bubble" style={{ color: "var(--pf-ink-soft)" }}>
                  {status?.liveAgentAvailable
                    ? "Choose a game study or ask eve your own question. You decide whether a proposed trial proceeds."
                    : status?.liveAgentReason ??
                      "Live LLM model unavailable in this environment — deterministic simulator, guardrail policy checks, paired validation, and PDF/CSV exports remain fully active."}
                </div>
              ) : (
                agentMessages.map((msg) => {
                  const txt = renderMessageText(msg);
                  const tools = renderToolParts(msg);
                  return (
                    <div key={msg.id} className="ptf-chat-bubble" data-role={msg.role}>
                      <div style={{ fontSize: "0.68rem", fontWeight: 750, textTransform: "uppercase", color: "var(--pf-ink-soft)", marginBottom: 3 }}>
                        {msg.role === "user" ? "Designer" : "eve Balance Agent"}
                      </div>
                      {txt ? <StudyMessage text={txt} /> : null}
                      {tools.length > 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: txt ? 6 : 0 }}>
                          {tools.map((tp) => (<React.Fragment key={tp.callId}>
                            <div
                              key={tp.callId}
                              className="ptf-mono"
                              style={{
                                fontSize: "0.71rem",
                                padding: "3px 6px",
                                borderRadius: 4,
                                background: "var(--pf-paper)",
                                border: "1px solid var(--pf-rule)",
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 6,
                              }}
                            >
                              <span>{tp.label || tp.name}</span>
                              <span style={{ fontWeight: 700 }}>{tp.state}</span>
                            </div>
                            {tp.state === "completed" && (tp.name === "inspect_study" || tp.name === "trial_study_edit") && tp.output != null && <details className="study-record"><summary>Read the tool record</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{typeof tp.output === "string" ? tp.output : JSON.stringify(tp.output,null,2)}</pre></details>}
                            </React.Fragment>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </TabsPanel>

          {/* TAB 2: Direct One-Number Patch & Policy Bounds Sandbox */}
          <TabsPanel value="sandbox" className="ptf-rail-scroll">
            <div style={{ fontSize: "0.78rem", color: "var(--pf-ink-soft)" }}>
              Manual Harbor Guild experiment. This sandbox tests your chosen card edit, separately from eve’s study approvals.
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: "0.75rem", fontWeight: 700 }}>
                Card
                <select
                  className="ptf-select"
                  value={selectedCardId}
                  onChange={(e) => {
                    const nextCard = e.target.value;
                    setSelectedCardId(nextCard);
                    setTargetValue(getCardFieldValue(catalog, nextCard, selectedField));
                  }}
                >
                  {(catalog?.cards ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({ARCHETYPE_META[c.archetype].shortLabel})
                    </option>
                  ))}
                </select>
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: 8 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: "0.75rem", fontWeight: 700 }}>
                  Numeric Field
                  <select
                    className="ptf-select"
                    value={selectedField}
                    onChange={(e) => {
                      const nextField = e.target.value as EditableNumericField;
                      setSelectedField(nextField);
                      const cur = getCardFieldValue(catalog, selectedCardId, nextField);
                      setTargetValue(Math.max(0, cur - 1));
                    }}
                  >
                    {EDITABLE_FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {FIELD_LABELS[f]} [{PATCH_POLICY_LIMITS.fieldBounds[f].min}..{PATCH_POLICY_LIMITS.fieldBounds[f].max}]
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: "0.75rem", fontWeight: 700 }}>
                  New Value
                  <input
                    type="number"
                    className="ptf-input"
                    style={{ height: 32 }}
                    value={targetValue}
                    onChange={(e) => setTargetValue(Number.parseInt(e.target.value || "0", 10))}
                  />
                </label>
              </div>

              {/* Numeric Bounds Visual Meter (@ui-sdk/react/meter) */}
              <div style={{ padding: "7px 9px", borderRadius: 6, background: "var(--pf-paper-soft)", border: "1px solid var(--pf-rule)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.73rem", marginBottom: 4 }}>
                  <span>
                    Current: <strong className="ptf-mono">{currentCardValue}</strong> → Proposed:{" "}
                    <strong className="ptf-mono">{targetValue}</strong>
                  </span>
                  <span className="ptf-mono">
                    Bounds [{fieldBounds.min}..{fieldBounds.max}]
                  </span>
                </div>
                <Meter
                  value={Math.max(fieldBounds.min, Math.min(fieldBounds.max, targetValue))}
                  min={fieldBounds.min}
                  max={fieldBounds.max}
                  className="ptf-meter"
                  aria-label={`${FIELD_LABELS[selectedField]} within policy bounds`}
                >
                  <MeterTrack className="ptf-meter-track">
                    <MeterIndicator
                      className="ptf-meter-indicator"
                      style={{
                        background:
                          targetValue < fieldBounds.min || targetValue > fieldBounds.max
                            ? "var(--pf-fail)"
                            : "var(--pf-teal)",
                      }}
                    />
                  </MeterTrack>
                </Meter>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: "0.73rem", fontWeight: 700 }}>
                  Validation Split
                  <select
                    className="ptf-select"
                    value={splitKind}
                    onChange={(e) => setSplitKind(e.target.value as "validation" | "retune_validation")}
                  >
                    <option value="validation">Validation (10001–10200)</option>
                    <option value="retune_validation">Fresh Retune (20001–20200)</option>
                  </select>
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.74rem", paddingTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={allowReuseSplit}
                    onChange={(e) => setAllowReuseSplit(e.target.checked)}
                  />
                  Allow split reuse (labelled)
                </label>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <Button
                  className="ptf-btn ptf-btn-primary"
                  disabled={isBusy || mode === "recorded_replay"}
                  onClick={() =>
                    void onRunPairedValidation({
                      patch: draftPatch,
                      splitKind,
                      allowReuseSplit,
                    })
                  }
                >
                  {busyAction === "validate" ? "Running Paired Validation…" : "Run this manual Harbor trial"}
                </Button>
                <div style={{ display: "flex", gap: 6 }}>
                  <Button
                    className="ptf-btn ptf-btn-sm"
                    style={{ flex: 1 }}
                    disabled={isBusy || mode === "recorded_replay"}
                    onClick={() => void handleCheckDraftPatch()}
                  >
                    Check Policy
                  </Button>
                  <Button
                    className="ptf-btn ptf-btn-sm ptf-btn-danger"
                    style={{ flex: 1 }}
                    disabled={isBusy || mode === "recorded_replay"}
                    onClick={() => void handleCheckIllegalGuardrail()}
                  >
                    Test Out-of-Bounds
                  </Button>
                </div>
              </div>

              {/* Quick verified experiment presets */}
              <div style={{ borderTop: "1px solid var(--pf-rule)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 5 }}>
                <div className="ptf-section-eyebrow">Quick Experiment Presets</div>
                <Button
                  className="ptf-btn ptf-btn-sm"
                  onClick={() => {
                    setSelectedCardId("tide_ledger");
                    setSelectedField("draw");
                    setTargetValue(0);
                  }}
                >
                  Tide Ledger · Draw 1 → 0 (Retains +2 Refund)
                </Button>
                <Button
                  className="ptf-btn ptf-btn-sm"
                  onClick={() => {
                    setSelectedCardId("tide_ledger");
                    setSelectedField("coinRefund");
                    setTargetValue(1);
                  }}
                >
                  Tide Ledger · Coin Refund 2 → 1 (Test Gate Failure)
                </Button>
              </div>

              {lastPolicyEval ? (
                <div className={lastPolicyEval.evaluation.allowed ? "ptf-diff-card" : "ptf-denial-card"}>
                  <strong>
                    {lastPolicyEval.evaluation.allowed
                      ? "✓ Policy Check Passed (HITL Eligible)"
                      : "✕ Policy Denied"}
                  </strong>
                  <span style={{ fontSize: "0.75rem" }}>
                    {lastPolicyEval.evaluation.reason ?? "All numeric bounds and card limits satisfied."}
                  </span>
                </div>
              ) : null}
            </div>
          </TabsPanel>

          {/* TAB 3: Revision Ledger via @ui-sdk/react/timeline */}
          <TabsPanel value="history" className="ptf-rail-scroll">
            {revisions.length === 0 ? (
              <div style={{ fontSize: "0.8rem", color: "var(--pf-ink-soft)" }}>
                No patch revisions recorded in this session yet. Denied checks, rejected approvals, and validated runs appear here.
              </div>
            ) : (
              <Timeline aria-label="Patch revision history" className="ptf-timeline">
                {revisions.map((rev) => {
                  const statusTone =
                    rev.status === "validated_passed"
                      ? "passed"
                      : rev.status === "validated_failed"
                        ? "failed"
                        : "denied";
                  return (
                    <TimelineItem key={rev.revisionId} className="ptf-timeline-item" data-status={statusTone}>
                      <TimelineMarker className="ptf-timeline-marker" />
                      <TimelineTitle style={{ fontSize: "0.8rem", fontWeight: 750 }}>
                        {rev.patch.title}
                      </TimelineTitle>
                      <TimelineTime
                        dateTime={rev.createdAt}
                        className="ptf-mono"
                        style={{ fontSize: "0.69rem", color: "var(--pf-ink-soft)" }}
                      >
                        {rev.status.replaceAll("_", " ").toUpperCase()}
                        {rev.validationReport?.split.reusedValidationSplit ? " · REUSED SPLIT" : ""}
                      </TimelineTime>
                      <TimelineDescription style={{ fontSize: "0.75rem", color: "var(--pf-ink-soft)", marginTop: 3 }}>
                        {rev.denialReason ?? rev.validationReport?.gate.summary ?? rev.patch.rationale}
                      </TimelineDescription>
                    </TimelineItem>
                  );
                })}
              </Timeline>
            )}
          </TabsPanel>

          {/* Bottom Composer for live eve agent */}
          {activeTab === "review" && <StudyTicket disabled={!status?.liveAgentAvailable || mode !== "live" || isBusy || Boolean(activeApproval)} onDraft={setPromptText} />}
          <form className="ptf-composer" onSubmit={(e) => void handleSubmitPrompt(e)}>
            <input
              type="text"
              className="ptf-input"
              placeholder={
                status?.liveAgentAvailable && mode === "live"
                  ? "Ask eve about a game study…"
                  : "Live agent disabled in this mode — use Patch tab"
              }
              value={promptText}
              aria-label="Editable message to eve"
              disabled={!status?.liveAgentAvailable || mode !== "live" || agentStatus === "resuming"}
              onChange={(e) => setPromptText(e.target.value)}
            />
            <Button
              type="submit"
              className="ptf-btn ptf-btn-primary"
              disabled={!status?.liveAgentAvailable || mode !== "live" || isBusy || promptText.trim().length === 0}
            >
              Ask eve
            </Button>
          </form>
        </Tabs>
      </div>
    </aside>
  );
}
