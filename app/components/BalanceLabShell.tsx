"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { BOT_POLICY_CAVEAT } from "@/shared/contracts";
import { useBalanceLab } from "@/app/lib/use-balance-lab";
import { BaselineAuditPanel } from "./BaselineAuditPanel";
import { DownloadSheetPanel } from "./DownloadSheetPanel";
import { HarborReplayPanel } from "./HarborReplayPanel";
import { LocalInteractiveBoard } from "./LocalInteractiveBoard";
import { PortHeading } from "./PortHeading";
import { PatchReviewRail } from "./PatchReviewRail";
import { ValidationResultPanel } from "./ValidationResultPanel";
import { CompassIcon, LockIcon } from "./icons";

type StationId = "table" | "replay" | "audit" | "patch" | "validation" | "exports";

const STATIONS: ReadonlyArray<{ id: StationId; label: string }> = [
  { id: "table", label: "Table" }, { id: "replay", label: "Replay" }, { id: "audit", label: "Captain’s Log" },
  { id: "patch", label: "Patch Review" }, { id: "validation", label: "Validation" }, { id: "exports", label: "Exports" },
];

export function BalanceLabShell() {
  const lab = useBalanceLab();
  const [room, setRoom] = useState<StationId>("table");
  const [selectedReplayId, setSelectedReplayId] = useState<string | null>(null);
  const [showingFailedDemo, setShowingFailedDemo] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const menuDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const menuSummaryRef = useRef<HTMLElement | null>(null);

  const closeMenu = useCallback((returnFocus = false) => {
    if (menuDetailsRef.current) {
      menuDetailsRef.current.open = false;
    }
    if (returnFocus) {
      menuSummaryRef.current?.focus();
    }
  }, []);

  const handleMenuKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDetailsElement>) => {
      if (event.key === "Escape" && menuDetailsRef.current?.open) {
        event.preventDefault();
        closeMenu(true);
      }
    },
    [closeMenu],
  );

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const details = menuDetailsRef.current;
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false;
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  const isRecorded = lab.mode === "recorded_replay";
  const needsSignIn = Boolean(lab.status?.authRequired && !lab.status.authenticated && lab.mode === "live");
  const canPlayTable = lab.mode === "live" && !needsSignIn;
  const pendingCount = lab.agent.pendingApprovals.length;
  const activeExploration = isRecorded ? lab.replayBundle?.exploration ?? null : lab.exploration;
  const activeValidation = isRecorded ? lab.replayBundle?.approvedValidation ?? null : lab.activeValidation;
  const failedDemoValidation = isRecorded ? lab.replayBundle?.failedGateDemo ?? null : null;
  const displayedValidation = showingFailedDemo && failedDemoValidation ? failedDemoValidation : activeValidation;
  const postPatchReplay = displayedValidation?.patched.featuredReplays?.[0] ?? null;
  const activePatch = displayedValidation?.patch ?? null;
  const provenanceLabel =
    isRecorded && lab.replayBundle
      ? lab.replayBundle.sourceProvenance
      : activeExploration
        ? `${activeExploration.executionProvenance.mode} · ${activeExploration.split.label} (${activeExploration.executionProvenance.durationMs} ms)`
        : "Local Harbor Guild · Ready";

  const handlePrimaryStart = useCallback(async () => {
    setShowingFailedDemo(false);
    if (lab.mode === "recorded_replay") lab.exitRecordedReplay();
    await lab.runExploration();
  }, [lab]);

  const handleToggleRecorded = useCallback(() => {
    if (lab.mode === "recorded_replay") {
      lab.exitRecordedReplay();
      setShowingFailedDemo(false);
      setRoom("table");
    } else {
      setRoom("replay");
      void lab.enterRecordedReplay();
    }
  }, [lab]);

  const handleInspectReplay = useCallback((matchId: string) => {
    setSelectedReplayId(matchId);
    setRoom("replay");
  }, []);

  const handleJumpToPatch = useCallback(() => setRoom("patch"), []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessCode.trim()) return;
    setAuthSubmitting(true);
    try {
      if (await lab.signIn(accessCode.trim())) setAccessCode("");
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="guild-shell" data-room={room}>
      <nav className="guild-nav" aria-label="Harbor Guild">
        <span className="guild-nav-brand">Harbor Guild</span>
        <button type="button" aria-current={room === "table" ? "page" : undefined} onClick={() => setRoom("table")}>Table</button>
        <small className="guild-nav-status">{isRecorded ? "Recorded" : "Local"}</small>
        {pendingCount > 0 && (
          <button type="button" className="hq-alert" onClick={handleJumpToPatch}>{pendingCount} pending</button>
        )}
        <details ref={menuDetailsRef} className="hq-menu" onKeyDown={handleMenuKeyDown}>
          <summary ref={menuSummaryRef}>Ship’s log</summary>
          <div className="hq-menu-panel">
            {STATIONS.filter((s) => s.id !== "table").map((s) => (
              <button
                key={s.id}
                type="button"
                aria-current={room === s.id ? "page" : undefined}
                onClick={() => { setRoom(s.id); closeMenu(true); }}
              >
                {s.label}
              </button>
            ))}
            <button
              type="button"
              disabled={Boolean(lab.busyAction || needsSignIn)}
              onClick={() => { setRoom("audit"); void handlePrimaryStart(); closeMenu(true); }}
            >
              Scout
            </button>
            {lab.status?.recordedReplayAvailable && (
              <button type="button" onClick={() => { handleToggleRecorded(); closeMenu(true); }}>
                {isRecorded ? "Use Local" : "Use Recorded"}
              </button>
            )}
          </div>
        </details>
      </nav>

      {isRecorded && lab.replayBundle ? (
        <div className="guild-notice guild-notice-recorded" role="status" data-testid="recorded-replay-banner">
          <span><strong>{lab.replayBundle.bannerLabel}</strong> — {lab.replayBundle.sourceProvenance}</span>
          <Button className="guild-btn guild-btn-sm" onClick={handleToggleRecorded}>Switch to Live Local</Button>
        </div>
      ) : null}
      {lab.error ? (
        <div className="guild-notice guild-notice-error" role="alert">
          <span>{lab.error}</span>
          <Button className="guild-btn guild-btn-sm" onClick={() => void lab.refreshState()}>Retry</Button>
        </div>
      ) : null}

      <main className="guild-stage">
        {room !== "table" && <PortHeading room={room} />}
        {canPlayTable ? (
          <section className="guild-room guild-room-table" hidden={room !== "table"} aria-hidden={room !== "table"} style={room !== "table" ? { display: "none" } : undefined} data-testid="station-table">
            <LocalInteractiveBoard activePatch={activePatch} />
          </section>
        ) : room === "table" ? (
          <section className="guild-room guild-room-empty" data-testid="station-table-locked">
            <p>{isRecorded ? "Recorded Replay Mode is read-only. Switch to Live Local to deal a match." : "Sign in to deal a live local match."}</p>
            {isRecorded ? <Button className="guild-btn guild-btn-primary" onClick={handleToggleRecorded}>Switch to Live Local</Button> : null}
          </section>
        ) : null}

        {room === "replay" ? (
          <section className="guild-room guild-room-replay" data-testid="station-replay">
            <HarborReplayPanel
              catalog={lab.catalog} featuredReplays={activeExploration?.featuredReplays ?? []} postPatchReplay={postPatchReplay}
              activePatch={activePatch} provenanceLabel={provenanceLabel}
              botCaveatShort="Heuristic bots only (Greedy-Tempo & Engine-First) — not human meta-play."
              selectedReplayId={selectedReplayId} onSelectReplayId={setSelectedReplayId}
              onJumpToPatch={handleJumpToPatch} enableLocalInteractivePlay={false}
            />
          </section>
        ) : null}

        {room === "audit" ? (
          <section className="guild-room guild-room-audit" data-testid="station-audit">
            <BaselineAuditPanel exploration={activeExploration} isBusy={lab.busyAction !== null} onRunExploration={() => void handlePrimaryStart()} onInspectReplay={handleInspectReplay} />
          </section>
        ) : null}

        {room === "patch" ? (
          <section className="guild-room guild-room-patch" data-testid="station-patch">
            <PatchReviewRail
              status={lab.status} catalog={lab.catalog} mode={lab.mode} busyAction={lab.busyAction}
              agentStatus={lab.agent.status} agentMessages={lab.agent.messages} agentError={lab.agent.error}
              pendingApprovals={lab.agent.pendingApprovals} revisions={lab.revisions}
              deniedPatchDemo={isRecorded ? lab.replayBundle?.deniedPatchDemo : null} activeValidation={displayedValidation}
              onSendAgentPrompt={lab.agent.send} onApproveInteraction={lab.agent.approveInteraction}
              onDenyInteraction={lab.agent.denyInteraction} onCancelAgent={lab.agent.cancel}
              onCheckPatchPolicy={lab.checkPatchPolicy}
              onRunPairedValidation={async (opts) => { setShowingFailedDemo(false); return await lab.runPairedValidation(opts); }}
            />
          </section>
        ) : null}

        {room === "validation" ? (
          <section className="guild-room guild-room-validation" data-testid="station-validation">
            <ValidationResultPanel catalog={lab.catalog} validation={activeValidation} failedDemoValidation={failedDemoValidation} showingFailedDemo={showingFailedDemo} onToggleFailedDemo={setShowingFailedDemo} />
          </section>
        ) : null}

        {room === "exports" ? (
          <section className="guild-room guild-room-exports" data-testid="station-exports">
            <DownloadSheetPanel catalog={lab.catalog} validation={displayedValidation} />
          </section>
        ) : null}
      </main>

      <Dialog open={needsSignIn}>
        {needsSignIn ? (
          <div className="guild-dialog-backdrop">
            <DialogContent className="guild-dialog-panel">
              <DialogTitle className="guild-dialog-title"><LockIcon size={18} /> Protected Guild Table Access</DialogTitle>
              <DialogDescription className="guild-dialog-desc">Enter the access code for this protected preview, or view the verified read-only Recorded Replay Mode.</DialogDescription>
              <form className="guild-dialog-form" onSubmit={(e) => void handleAuthSubmit(e)}>
                <input type="password" className="guild-input" placeholder="Preview access code" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} autoFocus />
                <div className="guild-dialog-actions">
                  <Button type="submit" className="guild-btn guild-btn-primary" disabled={authSubmitting}>{authSubmitting ? "Signing in…" : "Unlock Table"}</Button>
                  {lab.status?.recordedReplayAvailable ? <Button type="button" className="guild-btn" onClick={() => { setRoom("replay"); void lab.enterRecordedReplay(); }}>View Recorded Replay</Button> : null}
                </div>
              </form>
              <p className="guild-dialog-caveat">{BOT_POLICY_CAVEAT}</p>
            </DialogContent>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
