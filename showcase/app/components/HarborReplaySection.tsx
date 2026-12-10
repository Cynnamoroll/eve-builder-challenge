"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider";
import type {
  ArtManifest,
  BalancePatch,
  CardDefinition,
  MatchReplayTrace,
  PlayerSnapshot,
} from "./contracts";
import {
  ARCHETYPE_META,
  applyPatchToCards,
  extractPlayedSteps,
  fmtSigned,
} from "./ui-helpers";
import { HarborCard } from "./HarborCard";
import { CaptainQuay, HarborPiece } from "./CaptainQuay";
import { HarborVgpuCanvas, type HarborVgpuState, type VgpuRuntimeMode } from "./HarborVgpuCanvas";
import { ArchetypeGlyph, CargoIcon, CoinIcon, LockIcon, PauseIcon, PlayIcon } from "./icons";

export interface HarborReplayViewState {
  readonly version: "baseline" | "patched";
  readonly matchIdx: number;
  readonly turnIdx: number | null;
  readonly selectedStepIdx: number;
}

function findSpikeTurnIndex(replay: MatchReplayTrace | undefined): number {
  if (!replay || replay.turns.length === 0) return 0;
  let bestTurn = 0;
  let bestPlayCount = -1;
  replay.turns.forEach((turn, idx) => {
    const plays = extractPlayedSteps(turn).length;
    if (plays > bestPlayCount) {
      bestPlayCount = plays;
      bestTurn = idx;
    }
  });
  return bestTurn;
}

interface HarborReplaySectionProps {
  readonly baseCards: readonly CardDefinition[];
  readonly winCargo: number;
  readonly maxCoin: number;
  readonly approvedPatch: BalancePatch;
  readonly baselineReplays: readonly MatchReplayTrace[];
  readonly patchedReplays: readonly MatchReplayTrace[];
  readonly splitLabel: string;
  readonly artManifest: ArtManifest;
  readonly persistedState?: HarborReplayViewState;
  readonly onPersistedStateChange?: (next: HarborReplayViewState) => void;
}

function BerthRail({
  player,
  position,
  isActive,
  winCargo,
  cardNameById,
}: {
  readonly player: PlayerSnapshot;
  readonly position: "top" | "bottom";
  readonly isActive: boolean;
  readonly winCargo: number;
  readonly cardNameById: ReadonlyMap<string, string>;
}) {
  const guild = ARCHETYPE_META[player.archetype];
  return (
    <div
      className={`ptf-berth ${position === "bottom" ? "ptf-berth-bottom" : ""}`}
      data-active={isActive ? "true" : undefined}
    >
      <div className="ptf-berth-identity">
        <div className="ptf-berth-name">
          <ArchetypeGlyph archetype={player.archetype} size={13} />
          <span>{guild.label}</span>
          {isActive ? <span className="ptf-badge ptf-badge-warn">Active Turn</span> : null}
        </div>
        <div className="ptf-berth-sub">
          <span>Seat P{player.seat}</span>
          <span>·</span>
          <span className="ptf-mono">Bot: {player.botPolicy}</span>
          <span>·</span>
          <span>Hand {player.handCount}</span>
        </div>
      </div>

      <div className="ptf-cargo-race">
        <div className="ptf-cargo-race-head">
          <span>Cargo Hold (First to {winCargo} wins)</span>
          <div className="ptf-berth-engines">
            {player.enginesInPlay.length > 0 ? (
              player.enginesInPlay.map((eid, i) => (
                <span key={`${eid}-${i}`} className="ptf-moored-engine">
                  Engine: {cardNameById.get(eid) ?? eid}
                </span>
              ))
            ) : (
              <span style={{ opacity: 0.72 }}>No engines moored</span>
            )}
          </div>
        </div>
        <div className="ptf-cargo-pips" role="img" aria-label={`${guild.label}: ${player.cargo} of ${winCargo} Cargo`}>
          {Array.from({ length: winCargo }, (_, idx) => {
            const filled = idx < player.cargo;
            const isGoal = idx === winCargo - 1;
            return (
              <span
                key={idx}
                className="ptf-cargo-pip"
                data-filled={filled ? "true" : undefined}
                data-goal={isGoal ? "true" : undefined}
              />
            );
          })}
        </div>
      </div>

      <div className="ptf-berth-counters">
        <span className="ptf-berth-pill ptf-berth-pill-cargo" title="Cargo">
          <CargoIcon size={14} /> {player.cargo}/{winCargo}
        </span>
        <span className="ptf-berth-pill ptf-berth-pill-coin" title="Coin">
          <CoinIcon size={14} /> {player.coin}
        </span>
      </div>
    </div>
  );
}

export function HarborReplaySection({
  baseCards,
  winCargo,
  maxCoin,
  approvedPatch,
  baselineReplays,
  patchedReplays,
  splitLabel,
  artManifest,
  persistedState,
  onPersistedStateChange,
}: HarborReplaySectionProps) {
  const initialVersion = persistedState?.version ?? "baseline";
  const initialReplays = initialVersion === "baseline" ? baselineReplays : patchedReplays;
  const initialMatchIdx = Math.min(
    Math.max(persistedState?.matchIdx ?? 0, 0),
    Math.max(initialReplays.length - 1, 0),
  );
  const initialReplay = initialReplays[initialMatchIdx];
  const initialTurnIdx =
    persistedState?.turnIdx != null
      ? persistedState.turnIdx
      : findSpikeTurnIndex(initialReplay);

  const [version, setVersion] = useState<"baseline" | "patched">(initialVersion);
  const [matchIdx, setMatchIdx] = useState(initialMatchIdx);
  const [turnIdx, setTurnIdx] = useState(initialTurnIdx);
  const [selectedStepIdx, setSelectedStepIdx] = useState(persistedState?.selectedStepIdx ?? 0);
  const [playing, setPlaying] = useState(false);
  const [vgpuStatus, setVgpuStatus] = useState<{ mode: VgpuRuntimeMode; detail: string }>({
    mode: "initializing",
    detail: "Initializing vGPU layer",
  });
  const [pointer, setPointer] = useState<{ u: number; v: number }>({ u: 0.5, v: 0.5 });

  const replays = version === "baseline" ? baselineReplays : patchedReplays;
  const safeMatchIdx = Math.min(matchIdx, Math.max(replays.length - 1, 0));
  const currentReplay = replays[safeMatchIdx];

  const { cards: activeCards, patchedFieldMap } = useMemo(
    () => applyPatchToCards(baseCards, version === "patched" ? approvedPatch : null),
    [baseCards, approvedPatch, version],
  );

  const cardById = useMemo(() => new Map(activeCards.map((c) => [c.id, c])), [activeCards]);
  const cardNameById = useMemo(() => new Map(activeCards.map((c) => [c.id, c.name])), [activeCards]);

  // Jump straight to the dramatic spike turn when the viewer switches version or match
  const selectVersion = useCallback(
    (nextVersion: "baseline" | "patched") => {
      const nextReplays = nextVersion === "baseline" ? baselineReplays : patchedReplays;
      setVersion(nextVersion);
      setMatchIdx(0);
      setTurnIdx(findSpikeTurnIndex(nextReplays[0]));
      setSelectedStepIdx(0);
      setPlaying(false);
    },
    [baselineReplays, patchedReplays],
  );

  const selectMatch = useCallback(
    (nextMatchIdx: number) => {
      const clamped = Math.min(Math.max(nextMatchIdx, 0), Math.max(replays.length - 1, 0));
      setMatchIdx(clamped);
      setTurnIdx(findSpikeTurnIndex(replays[clamped]));
      setSelectedStepIdx(0);
      setPlaying(false);
    },
    [replays],
  );

  const totalTurns = currentReplay?.turns.length ?? 1;
  const safeTurnIdx = Math.min(turnIdx, Math.max(totalTurns - 1, 0));
  const currentTurn = currentReplay?.turns[safeTurnIdx];

  const steps = useMemo(() => (currentTurn ? extractPlayedSteps(currentTurn) : []), [currentTurn]);
  const safeStepIdx = Math.min(selectedStepIdx, Math.max(steps.length - 1, 0));
  const selectedStep = steps[safeStepIdx];

  useEffect(() => {
    onPersistedStateChange?.({
      version,
      matchIdx: safeMatchIdx,
      turnIdx: safeTurnIdx,
      selectedStepIdx: safeStepIdx,
    });
  }, [onPersistedStateChange, version, safeMatchIdx, safeTurnIdx, safeStepIdx]);

  // Auto-advance playback across recorded turns (pure browser timer)
  useEffect(() => {
    if (!playing || !currentReplay) return;
    const id = window.setInterval(() => {
      setTurnIdx((prev) => {
        if (prev + 1 >= currentReplay.turns.length) {
          setPlaying(false);
          return prev;
        }
        setSelectedStepIdx(0);
        return prev + 1;
      });
    }, 1850);
    return () => window.clearInterval(id);
  }, [playing, currentReplay]);

  const handleVgpuMode = useCallback((mode: VgpuRuntimeMode, detail: string) => {
    setVgpuStatus({ mode, detail });
  }, []);

  if (!currentReplay || !currentTurn) {
    return null;
  }

  const p1 = currentTurn.endState.p1;
  const p2 = currentTurn.endState.p2;
  const activeSeat = currentTurn.activeSeat;
  const activePlayer = activeSeat === 1 ? p1 : p2;
  const activeGuild = ARCHETYPE_META[currentTurn.activeArchetype];

  const vgpuScene: HarborVgpuState = {
    p1Cargo: p1.cargo,
    p2Cargo: p2.cargo,
    winCargo,
    activeCoin: selectedStep ? selectedStep.coinAfter : activePlayer.coin,
    maxCoin,
    selectedStepNorm: steps.length > 1 ? safeStepIdx / (steps.length - 1) : 0.5,
    refundIntensity: selectedStep ? Math.min(selectedStep.totalRefundCoin / 2, 1) : 0,
    cargoBurst: selectedStep ? Math.min(Math.max(selectedStep.cargoDelta, 0) / 3, 1) : 0,
    drawBurst: selectedStep ? Math.min(selectedStep.drawDelta / 2, 1) : 0,
    engineActive: activePlayer.enginesInPlay.length > 0,
    guildShaderIndex: activeGuild.shaderIndex,
    isPatched: version === "patched",
    pointerU: pointer.u,
    pointerV: pointer.v,
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    setPointer({
      u: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      v: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    });
  };

  return (
    <section id="harbor-replay" className="ptf-section hg-table-stage">
        {/* Dusk Harbor Arena Board (quiet central play lane x: 16%–84%, y: 12%–88%) */}
        <div className="ptf-arena-board ptf-arena-board--showcase" onPointerMove={handlePointerMove}>
          

          

          <div className="ptf-arena-content">
            {/* Far Opponent Pirate Quay (Seat 2) */}
            <CaptainQuay
              seat={2}
              name={`Capt. Rook · ${ARCHETYPE_META[currentReplay.p2Archetype].shortLabel}`}
              cargo={p2.cargo}
              coin={p2.coin}
              deck={p2.deckCount}
              hand={p2.handCount}
              goal={winCargo}
              near={false}
              live={false}
              label={activeSeat === 2 ? "TURN END · ACTIVE" : "TURN END · SEAT 2"}
            />

            {/* Open Water Center — Small Selected Piece Only */}
            <div className="ptf-channel-lane hg-open-mat">
            <picture className="hg-mat-picture" aria-hidden="true">
            <source
              srcSet="/art/arena-playmat-960.webp 960w, /art/arena-playmat-1440.webp 1440w, /art/arena-playmat-1920.webp 1920w"
              sizes="(max-width: 960px) 100vw, 1360px"
              type="image/webp"
            />
            <img
              src="/art/arena-playmat-1440.jpg"
              alt="Dusk Harbor miniature tabletop playmat with timber quays flanking a quiet dark twilight water basin"
              width={1440}
              height={810}

            />
          </picture>
            <div className="hg-localized-flow" data-active-flow={Boolean(selectedStep)}><HarborVgpuCanvas scene={vgpuScene} onModeChange={handleVgpuMode} /></div>
              {(() => {
                if (!selectedStep) {
                  return (
                    <span className="ptf-channel-pill">
                      T{currentTurn.turnNumber} · {activeGuild.shortLabel} (Pass)
                    </span>
                  );
                }
                const selectedCard = cardById.get(selectedStep.cardId) as unknown as
                  | Record<string, unknown>
                  | undefined;
                const rawKind = String(
                  selectedCard?.kind ?? selectedCard?.type ?? selectedCard?.cardType ?? ""
                ).toLowerCase();
                const pieceKind: "engine" | "action" =
                  rawKind === "engine" ||
                  (Array.isArray(activePlayer.enginesInPlay) &&
                    (activePlayer.enginesInPlay as unknown[]).includes(selectedStep.cardId))
                    ? "engine"
                    : "action";
                return (
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      pointerEvents: "auto",
                    }}
                    aria-label={`Selected play #${selectedStep.stepIndex + 1}: ${selectedStep.cardName}`}
                  >
                    <span className="ptf-channel-pill ptf-mono">
                      T{currentTurn.turnNumber} · #{selectedStep.stepIndex + 1}
                    </span>
                    <HarborPiece
                      id={selectedStep.cardId}
                      name={selectedStep.cardName}
                      kind={pieceKind}
                    />
                  </div>
                );
              })()}
            </div>

            {/* Near Pirate Quay (Seat 1) */}
            <CaptainQuay
              seat={1}
              name={`Capt. Sable · ${ARCHETYPE_META[currentReplay.p1Archetype].shortLabel}`}
              cargo={p1.cargo}
              coin={p1.coin}
              deck={p1.deckCount}
              hand={p1.handCount}
              goal={winCargo}
              near={true}
              live={false}
              label={activeSeat === 1 ? "TURN END · ACTIVE" : "TURN END · SEAT 1"}
            />
          </div>
        {/* Turn Scrubber Bar (@ui-sdk/react Button + Slider) */}
        <div className="ptf-playback-bar hg-watch-helm" role="region" aria-label="Replay playback controls">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Button
              className="ptf-btn ptf-btn-primary ptf-btn-sm"
              onClick={() => {
                if (safeTurnIdx >= totalTurns - 1) setTurnIdx(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
              {playing ? "Pause" : "Play Turns"}
            </Button>
            <Button
              className="ptf-btn ptf-btn-sm"
              disabled={safeTurnIdx <= 0}
              onClick={() => {
                setPlaying(false);
                setTurnIdx((t) => Math.max(0, t - 1));
                setSelectedStepIdx(0);
              }}
            >
              Prev
            </Button>
            <Button
              className="ptf-btn ptf-btn-sm"
              disabled={safeTurnIdx >= totalTurns - 1}
              onClick={() => {
                setPlaying(false);
                setTurnIdx((t) => Math.min(totalTurns - 1, t + 1));
                setSelectedStepIdx(0);
              }}
            >
              Next
            </Button>
          </div>

          <Slider
            className="ptf-slider"
            min={0}
            max={Math.max(totalTurns - 1, 1)}
            step={1}
            value={safeTurnIdx}
            onValueChange={(val) => {
              const next = Array.isArray(val) ? (val[0] ?? 0) : val;
              setPlaying(false);
              setTurnIdx(next);
              setSelectedStepIdx(0);
            }}
            aria-label="Scrub recorded match turn"
          >
            <SliderControl className="ptf-slider-control">
              <SliderTrack className="ptf-slider-track">
                <SliderIndicator className="ptf-slider-indicator" />
                <SliderThumb className="ptf-slider-thumb" />
              </SliderTrack>
            </SliderControl>
          </Slider>

          <span className="ptf-mono" style={{ fontSize: "0.78rem", fontWeight: 700, whiteSpace: "nowrap" }}>
            Turn {currentTurn.turnNumber} ({safeTurnIdx + 1}/{totalTurns})
          </span>
        </div>

        </div>

      <div className="ptf-section-body hg-below-stage">
        <details className="hg-match-settings">
          <summary className="hg-match-settings-summary">Match settings</summary>
          <div className="hg-match-settings-body">
      <div className="ptf-section-header hg-match-settings-version">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <SegmentedControl
            className="ptf-seg"
            value={version}
            onValueChange={(val) => {
              if (val === "baseline" || val === "patched") {
                selectVersion(val);
              }
            }}
            aria-label="Replay rules version"
          >
            <SegmentedControlIndicator className="ptf-seg-indicator" />
            <SegmentedControlItem className="ptf-seg-item" value="baseline">
              Baseline · Draw 1
            </SegmentedControlItem>
            <SegmentedControlItem className="ptf-seg-item" value="patched">
              Patched · Draw 0
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
      </div>

        {/* Match Selector Row */}
        <div className="ptf-replay-toolbar">
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="ptf-section-eyebrow">Recorded Matches ({splitLabel}):</span>
            {replays.map((r, idx) => (
              <button
                key={r.matchId}
                type="button"
                className={`ptf-btn ptf-btn-sm ${idx === safeMatchIdx ? "ptf-btn-primary" : ""}`}
                onClick={() => selectMatch(idx)}
              >
                {ARCHETYPE_META[r.p1Archetype].shortLabel} vs {ARCHETYPE_META[r.p2Archetype].shortLabel} · T{r.winTurn}
              </button>
            ))}
          </div>

          <span className="ptf-badge ptf-badge-teal" data-vgpu-badge={vgpuStatus.mode}>
            {vgpuStatus.mode === "webgpu_active" ? "vGPU WebGPU Active" : "2D SVG Flow Fallback"}
          </span>
        </div>

          </div>
        </details>

        {/* Below-Board Step Selector, Selected Card Rule, and Turn Results */}
        <div
          className="ptf-replay-results"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            marginTop: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div
              role="group"
              aria-label={`Turn ${currentTurn.turnNumber} play steps`}
              style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
            >
              <span className="ptf-channel-pill">
                Turn {currentTurn.turnNumber} · {activeGuild.label} (P{activeSeat})
              </span>
              {steps.length === 0 ? (
                <span className="ptf-channel-pill ptf-mono">No cards played (pass)</span>
              ) : (
                steps.map((step, idx) => (
                  <button
                    key={`${step.eventSeq}-${idx}`}
                    type="button"
                    className={`ptf-btn ptf-btn-sm ${idx === safeStepIdx ? "ptf-btn-primary" : ""}`}
                    aria-pressed={idx === safeStepIdx}
                    onClick={() => setSelectedStepIdx(idx)}
                  >
                    #{idx + 1} {step.cardName}
                  </button>
                ))
              )}
            </div>

            <span className="ptf-channel-pill ptf-mono">
              Winner: {ARCHETYPE_META[currentReplay.winnerArchetype].shortLabel} (T{currentReplay.winTurn})
            </span>
          </div>

          <div
            className="ptf-channel-note"
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            {(() => {
              if (!selectedStep) {
                return (
                  <>
                    <div>{currentReplay.highlightSummary}</div>
                    <span className="ptf-mono" style={{ whiteSpace: "nowrap", color: "#9bf2c6" }}>
                      P1 {p1.cargo}/{winCargo} Cargo ({p1.coin} Coin) · P2 {p2.cargo}/{winCargo} Cargo ({p2.coin} Coin)
                    </span>
                  </>
                );
              }

              const selectedCard = cardById.get(selectedStep.cardId) as unknown as
                | Record<string, unknown>
                | undefined;
              const rawKind = String(
                selectedCard?.kind ?? selectedCard?.type ?? selectedCard?.cardType ?? ""
              ).toLowerCase();
              const pieceKind: "engine" | "action" =
                rawKind === "engine" ||
                (Array.isArray(activePlayer.enginesInPlay) &&
                  (activePlayer.enginesInPlay as unknown[]).includes(selectedStep.cardId))
                  ? "engine"
                  : "action";
              const cardCost = typeof selectedCard?.cost === "number" ? selectedCard.cost : undefined;
              const rawRuleCandidates = [
                selectedCard?.rulesText,
                selectedCard?.ruleText,
                selectedCard?.rule,
                selectedCard?.text,
                selectedCard?.effectText,
                selectedCard?.effect,
                selectedCard?.rules,
                selectedCard?.ability,
                selectedCard?.summary,
                selectedCard?.description,
              ];
              const ruleText = rawRuleCandidates.reduce<string | undefined>((found, val) => {
                if (found) return found;
                if (typeof val === "string" && val.trim().length > 0) return val.trim();
                if (Array.isArray(val)) {
                  const joined = val
                    .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
                    .join(" · ");
                  if (joined.length > 0) return joined;
                }
                return undefined;
              }, undefined);
              const patchedInfo = patchedFieldMap.get(selectedStep.cardId);
              const isCardPatched =
                version === "patched" &&
                Boolean(
                  patchedInfo &&
                    (Array.isArray(patchedInfo)
                      ? patchedInfo.length > 0
                      : patchedInfo instanceof Set
                        ? patchedInfo.size > 0
                        : patchedInfo.size > 0)
                );

              return (
                <>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 360px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>
                        Play #{selectedStep.stepIndex + 1}: {selectedStep.cardName}
                      </strong>
                      <span className="ptf-mono" style={{ opacity: 0.85, fontSize: "0.85em" }}>
                        {pieceKind === "engine" ? "Engine" : "Action"}
                        {cardCost !== undefined ? ` · Cost ${cardCost}` : ""}
                      </span>
                      {isCardPatched ? (
                        <span className="ptf-badge ptf-badge-teal">Patched</span>
                      ) : null}
                    </div>

                    {ruleText ? (
                      <div style={{ color: "#eef4fb", lineHeight: 1.45 }}>
                        <strong style={{ color: "#9fd6ff" }}>Rule:</strong> {ruleText}
                      </div>
                    ) : null}

                    <div style={{ opacity: 0.92, lineHeight: 1.4 }}>
                      <strong>Result:</strong> {selectedStep.note}
                      {selectedStep.triggeredEffects.length > 0 ? (
                        <span style={{ color: "#f9d58b" }}>
                          {" "}
                          | Triggers:{" "}
                          {selectedStep.triggeredEffects
                            .map((ev) => `${ev.sourceCardName ?? ev.cardName ?? ev.kind} (${ev.note})`)
                            .join(" · ")}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <span className="ptf-mono" style={{ whiteSpace: "nowrap", color: "#9bf2c6" }}>
                    After #{selectedStep.stepIndex + 1}: {selectedStep.cargoAfter} Cargo ·{" "}
                    {selectedStep.coinAfter} Coin
                    {selectedStep.drawDelta > 0 ? ` · ${fmtSigned(selectedStep.drawDelta)} Draw` : ""}
                    {selectedStep.totalRefundCoin > 0 ? ` · +${selectedStep.totalRefundCoin} Refund` : ""}
                  </span>
                </>
              );
            })()}
          </div>
        </div>

        {/* Honest Non-Runnable Provenance Strip */}
        <div className="ptf-provenance-strip">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <LockIcon size={13} />
            <strong>Recorded trace only (non-runnable):</strong>{" "}
            <code className="ptf-mono">{currentReplay.matchId}</code> · seed{" "}
            <code className="ptf-mono">{currentReplay.seed}</code> (swap {currentReplay.sideSwapIndex})
          </span>
          <span className="ptf-mono">
            Highlight: {currentReplay.highlightSummary}
          </span>
        </div>
      </div>
    </section>
  );
}
