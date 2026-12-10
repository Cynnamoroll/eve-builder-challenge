"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@ui-sdk/react/button";
import { Meter, MeterIndicator, MeterTrack } from "@ui-sdk/react/meter";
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
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type {
  BalancePatch,
  CardDefinition,
  GameCatalog,
  MatchReplayTrace,
  PlayerSnapshot,
} from "@/shared/contracts";
import { HarborCard } from "./HarborCard";
import { CaptainQuay, HarborPiece } from "./CaptainQuay";
import { LocalInteractiveBoard } from "./LocalInteractiveBoard";
import { HarborVgpuCanvas, type HarborVgpuState, type VgpuRuntimeMode } from "./HarborVgpuCanvas";
import {
  ArchetypeGlyph,
  CargoIcon,
  CoinIcon,
  DrawIcon,
  PauseIcon,
  PlayIcon,
} from "./icons";
import {
  ARCHETYPE_META,
  SAMPLE_RULES_WALKTHROUGH,
  applyPatchToCards,
  extractPlayedSteps,
} from "./ui-helpers";

export interface HarborReplayPanelProps {
  readonly enableLocalInteractivePlay?: boolean;
  readonly catalog: GameCatalog | null;
  readonly featuredReplays: readonly MatchReplayTrace[];
  readonly postPatchReplay?: MatchReplayTrace | null;
  readonly activePatch?: BalancePatch | null;
  readonly provenanceLabel: string;
  readonly botCaveatShort: string;
  readonly selectedReplayId?: string | null;
  readonly onSelectReplayId?: (id: string) => void;
  readonly onJumpToPatch?: () => void;
}

function BerthRow({
  snapshot,
  isTop,
  isActiveTurn,
  winCargo,
  maxCoin,
  cardMap,
}: {
  readonly snapshot: PlayerSnapshot;
  readonly isTop: boolean;
  readonly isActiveTurn: boolean;
  readonly winCargo: number;
  readonly maxCoin: number;
  readonly cardMap: ReadonlyMap<string, CardDefinition>;
}) {
  const guild = ARCHETYPE_META[snapshot.archetype];
  const pips = Array.from({ length: winCargo }, (_, idx) => idx + 1);

  return (
    <div
      className={`ptf-berth ${isTop ? "ptf-berth-top" : "ptf-berth-bottom"}`}
      data-active={isActiveTurn ? "true" : "false"}
    >
      <div className="ptf-berth-identity">
        <div className="ptf-berth-name">
          <span
            style={{
              width: 20,
              height: 20,
              borderRadius: 5,
              background: guild.color,
              color: "#fff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <ArchetypeGlyph archetype={snapshot.archetype} size={12} />
          </span>
          <span>{guild.label}</span>
        </div>
        <div className="ptf-berth-sub">
          <span className="ptf-mono">P{snapshot.seat}</span>
          <span>·</span>
          <span>{snapshot.botPolicy}</span>
          {isActiveTurn ? (
            <span
              style={{
                padding: "0 5px",
                borderRadius: 4,
                background: "rgba(232,145,58,0.26)",
                color: "#ffd992",
                fontWeight: 700,
              }}
            >
              Active Turn
            </span>
          ) : null}
        </div>
      </div>

      {/* Visible 12-Cargo Race Track + Accessible UI SDK Meter */}
      <div className="ptf-cargo-race">
        <div className="ptf-cargo-race-head">
          <span>
            {isTop ? "Opponent Berth" : "Player Berth"} · First to <strong>{winCargo} Cargo</strong>
          </span>
          <div className="ptf-berth-engines">
            {snapshot.enginesInPlay.length > 0 ? (
              snapshot.enginesInPlay.map((engId, idx) => (
                <span key={`${engId}-${idx}`} className="ptf-moored-engine">
                  ⚓ {cardMap.get(engId)?.name ?? engId.split("_").map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p)).join(" ")}
                </span>
              ))
            ) : (
              <span style={{ opacity: 0.65 }}>No engines moored</span>
            )}
          </div>
        </div>

        <div className="ptf-cargo-pips" aria-hidden="true">
          {pips.map((slot) => (
            <div
              key={slot}
              className="ptf-cargo-pip"
              data-filled={snapshot.cargo >= slot ? "true" : undefined}
              data-goal={slot === winCargo ? "true" : undefined}
              title={`Cargo ${slot}/${winCargo}`}
            />
          ))}
        </div>

        <Meter
          value={Math.min(snapshot.cargo, winCargo)}
          min={0}
          max={winCargo}
          aria-label={`${guild.label} Cargo progress: ${snapshot.cargo} of ${winCargo}`}
          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", opacity: 0 }}
        >
          <MeterTrack>
            <MeterIndicator />
          </MeterTrack>
        </Meter>
      </div>

      {/* Crisp DOM-readable Cargo, Coin & Hand Counters */}
      <div className="ptf-berth-counters">
        <span className="ptf-berth-pill ptf-berth-pill-cargo" title={`Cargo ${snapshot.cargo} of ${winCargo}`}>
          <CargoIcon size={14} />
          <span>
            {snapshot.cargo}/{winCargo}
          </span>
        </span>
        <span className="ptf-berth-pill ptf-berth-pill-coin" title={`Coin ${snapshot.coin} of ${maxCoin}`}>
          <CoinIcon size={14} />
          <span>
            {snapshot.coin}/{maxCoin}
          </span>
        </span>
        <span className="ptf-berth-pill ptf-berth-pill-hand" title={`Cards in hand: ${snapshot.handCount}`}>
          <DrawIcon size={13} />
          <span>Hand {snapshot.handCount}</span>
        </span>
      </div>
    </div>
  );
}

/**
 * Pure presentational Harbor Guild Interactive Tabletop Arena & Card Codex.
 * Decoupled from useEveAgent / live API hooks so it can also power the read-only public showcase.
 */
export function HarborReplayPanel({
  enableLocalInteractivePlay = false,
  catalog,
  featuredReplays,
  postPatchReplay,
  activePatch,
  provenanceLabel,
  botCaveatShort,
  selectedReplayId,
  onSelectReplayId,
  onJumpToPatch,
}: HarborReplayPanelProps) {
  const winCargo = catalog?.winCargo ?? 12;
  const maxCoin = catalog?.maxCoin ?? 10;

  const replayOptions = useMemo(() => {
    const list: Array<{ id: string; label: string; trace: MatchReplayTrace; isSample: boolean }> = [];
    featuredReplays.slice(0, 2).forEach((trace, idx) => {
      list.push({
        id: trace.matchId,
        label: idx === 0 ? `Baseline #${trace.seed}` : `Match #${trace.seed}`,
        trace,
        isSample: false,
      });
    });
    if (postPatchReplay) {
      list.push({
        id: postPatchReplay.matchId,
        label: `Patched #${postPatchReplay.seed}`,
        trace: postPatchReplay,
        isSample: false,
      });
    }
    if (list.length === 0) {
      list.push({
        id: SAMPLE_RULES_WALKTHROUGH.matchId,
        label: "Rules Preview",
        trace: SAMPLE_RULES_WALKTHROUGH,
        isSample: true,
      });
    }
    return list;
  }, [featuredReplays, postPatchReplay]);

  const [internalReplayId, setInternalReplayId] = useState<string>(replayOptions[0].id);
  const effectiveReplayId =
    (selectedReplayId && replayOptions.some((r) => r.id === selectedReplayId) ? selectedReplayId : null) ??
    (replayOptions.some((r) => r.id === internalReplayId) ? internalReplayId : replayOptions[0].id);

  const activeEntry = replayOptions.find((r) => r.id === effectiveReplayId) ?? replayOptions[0];
  const trace = activeEntry.trace;

  const { cards: effectiveCards, patchedFieldMap } = useMemo(() => {
    const baseCards = catalog?.cards ?? [];
    return applyPatchToCards(
      baseCards,
      trace.rulesVersion === "patched" ? activePatch : null,
    );
  }, [catalog, activePatch, trace.rulesVersion]);

  const cardMap = useMemo(() => {
    const map = new Map<string, CardDefinition>();
    for (const c of effectiveCards) map.set(c.id, c);
    return map;
  }, [effectiveCards]);

  const highlightTurnIdx = useMemo(() => {
    if (trace.turns.length === 0) return 0;
    let bestIdx = trace.turns.length - 1;
    let bestScore = -1;
    trace.turns.forEach((turn, idx) => {
      const steps = extractPlayedSteps(turn);
      const cargoGain = steps.reduce((acc, s) => acc + Math.max(0, s.cargoDelta), 0);
      const triggers = steps.reduce((acc, s) => acc + s.triggeredEffects.length, 0);
      const score = cargoGain * 3 + steps.length * 2 + triggers * 2;
      if (score >= bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }, [trace]);

  const [turnIdx, setTurnIdx] = useState<number>(highlightTurnIdx);
  const [selectedStepIdx, setSelectedStepIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [pointerUV, setPointerUV] = useState<[number, number]>([0.52, 0.5]);
  const [vgpuMode, setVgpuMode] = useState<VgpuRuntimeMode>("initializing");
  const [codexFilter, setCodexFilter] = useState<string>("all");

  useEffect(() => {
    setTurnIdx(highlightTurnIdx);
    setSelectedStepIdx(0);
    setIsPlaying(false);
  }, [trace.matchId, highlightTurnIdx]);

  const currentTurn = trace.turns[Math.min(turnIdx, Math.max(0, trace.turns.length - 1))];
  const steps = useMemo(() => (currentTurn ? extractPlayedSteps(currentTurn) : []), [currentTurn]);
  const clampedStepIdx = Math.min(selectedStepIdx, Math.max(0, steps.length - 1));
  const activeStep = steps[clampedStepIdx] ?? null;

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setTurnIdx((prev) => {
        if (prev + 1 < trace.turns.length) {
          setSelectedStepIdx(0);
          return prev + 1;
        }
        setIsPlaying(false);
        return prev;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [isPlaying, trace.turns.length]);

  const handleSelectReplay = useCallback(
    (nextId: string) => {
      setInternalReplayId(nextId);
      onSelectReplayId?.(nextId);
    },
    [onSelectReplayId],
  );

  const { topSeat, bottomSeat } = useMemo(() => {
    if (!currentTurn) {
      const emptyP1: PlayerSnapshot = {
        seat: 1,
        archetype: "smuggler",
        botPolicy: "engine-first",
        coin: 3,
        cargo: 0,
        handCount: 4,
        deckCount: 8,
        discardCount: 0,
        enginesInPlay: [],
      };
      const emptyP2: PlayerSnapshot = {
        seat: 2,
        archetype: "merchant",
        botPolicy: "greedy-tempo",
        coin: 1,
        cargo: 0,
        handCount: 4,
        deckCount: 8,
        discardCount: 0,
        enginesInPlay: [],
      };
      return { topSeat: emptyP2, bottomSeat: emptyP1 };
    }

    const p1 = { ...currentTurn.endState.p1 };
    const p2 = { ...currentTurn.endState.p2 };
    if (activeStep) {
      if (currentTurn.activeSeat === 1) {
        p1.coin = activeStep.coinAfter;
        p1.cargo = activeStep.cargoAfter;
      } else {
        p2.coin = activeStep.coinAfter;
        p2.cargo = activeStep.cargoAfter;
      }
    }
    return { topSeat: p2, bottomSeat: p1 };
  }, [currentTurn, activeStep]);

  const vgpuScene: HarborVgpuState = useMemo(() => {
    const activeSnap = currentTurn?.activeSeat === 2 ? topSeat : bottomSeat;
    const stepNorm = steps.length <= 1 ? 0.5 : clampedStepIdx / (steps.length - 1);
    const refundIntensity = activeStep ? Math.min(1, activeStep.totalRefundCoin / 2) : 0;
    const cargoBurst = activeStep ? Math.min(1, Math.max(0, activeStep.cargoDelta) / 3) : 0;
    const drawBurst = activeStep ? Math.min(1, Math.max(0, activeStep.drawDelta) / 2) : 0;
    return {
      p1Cargo: bottomSeat.cargo,
      p2Cargo: topSeat.cargo,
      winCargo,
      activeCoin: activeSnap.coin,
      maxCoin,
      selectedStepNorm: stepNorm,
      refundIntensity,
      cargoBurst,
      drawBurst,
      engineActive: activeSnap.enginesInPlay.length > 0,
      guildShaderIndex: ARCHETYPE_META[activeSnap.archetype].shaderIndex,
      isPatched: trace.rulesVersion === "patched",
      pointerU: pointerUV[0],
      pointerV: pointerUV[1],
    };
  }, [
    currentTurn,
    topSeat,
    bottomSeat,
    winCargo,
    maxCoin,
    steps.length,
    clampedStepIdx,
    activeStep,
    trace.rulesVersion,
    pointerUV,
  ]);

  const handleVgpuMode = useCallback((mode: VgpuRuntimeMode) => {
    setVgpuMode(mode);
  }, []);

  const codexCards = useMemo(() => {
    const all = catalog?.cards ?? [];
    if (codexFilter === "all") return all;
    return all.filter((c) => c.archetype === codexFilter);
  }, [catalog, codexFilter]);

  return (
    <section
      id="harbor-replay"
      data-testid="harbor-replay"
      className="ptf-section ptf-section-hero"
      aria-label="Harbor Guild Interactive Match Replay"
    >
      <Tabs defaultValue="arena">
        <div className="ptf-section-header">
          <div className="ptf-section-title-row">
            <div>
              <div className="ptf-section-eyebrow">Harbor Guild Tabletop Arena</div>
              <h2 className="ptf-section-title">
                {activeEntry.isSample
                  ? "Rules Preview Turn Chain — Run Exploration for Measured Matches"
                  : `Seed #${trace.seed} · ${ARCHETYPE_META[trace.winnerArchetype].label} wins on Turn ${trace.winTurn}`}
              </h2>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {replayOptions.length > 1 ? (
              <SegmentedControl
                aria-label="Select match replay"
                value={effectiveReplayId}
                onValueChange={(val) => {
                  if (val) handleSelectReplay(val);
                }}
                className="ptf-seg"
              >
                <SegmentedControlIndicator className="ptf-seg-indicator" />
                {replayOptions.map((opt) => (
                  <SegmentedControlItem key={opt.id} value={opt.id} className="ptf-seg-item">
                    {opt.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            ) : null}

            <TabsList aria-label="Arena or Card Codex" className="ptf-tabs-list">
              {enableLocalInteractivePlay && (
                <TabsTab value="local-turn" className="ptf-tabs-tab" data-testid="open-local-turn">Play a Turn</TabsTab>
              )}
              <TabsTab value="arena" className="ptf-tabs-tab">
                Tabletop Replay
              </TabsTab>
              <TabsTab value="codex" className="ptf-tabs-tab">
                18 Cards
              </TabsTab>
            </TabsList>
          </div>
        </div>

        <TabsPanel value="arena" className="ptf-section-body" style={{ gap: 9, paddingTop: 10, paddingBottom: 11 }}>
          {/* Interactive Harbor Tabletop Board with Original Painted Playmat + vgpu Overlay */}
          <div
            className="ptf-arena-board"
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                setPointerUV([
                  Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
                  Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
                ]);
              }
            }}
          >
            {/* Layer 1: Original 16:9 Dusk Harbor Playmat from /public/art/ */}
            

            {/* Layer 2: Real vgpu WebGPU Interactive Flow Overlay (transparent over playmat) */}
            

            {/* Layer 3: Crisp Quays, Moored Engines & Active Step Token */}
            <div className="ptf-arena-content">
              <CaptainQuay
                seat={topSeat.seat}
                name={`${topSeat.seat === 1 ? "Captain Sable" : "Captain Rook"} · ${ARCHETYPE_META[topSeat.archetype].label}`}
                cargo={topSeat.cargo}
                coin={topSeat.coin}
                deck={topSeat.deckCount}
                hand={topSeat.handCount}
                goal={winCargo}
                near={false}
                label={`${currentTurn?.activeSeat === 2 ? "FAR QUAY · ACTIVE" : "FAR QUAY"}${topSeat.discardCount > 0 ? ` · Discard ${topSeat.discardCount}` : ""}`}
              />

              <div className="hg-open-mat hg-replay-water">
            <picture className="hg-mat-picture" aria-hidden="true">
              <source
                type="image/webp"
                srcSet="/art/arena-playmat-960.webp 960w, /art/arena-playmat-1440.webp 1440w, /art/arena-playmat-1920.webp 1920w"
                sizes="(max-width: 960px) 100vw, 1440px"
              />
              <img
                src="/art/arena-playmat-1440.jpg"
                alt=""
                width={1440}
                height={810}
                loading="eager"
                decoding="async"

              />
            </picture>
            <div className="hg-localized-flow" data-active-flow={Boolean(activeStep)}><HarborVgpuCanvas scene={vgpuScene} onModeChange={handleVgpuMode} /></div>
                <div
                  aria-label="Far quay engines in play"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    flexWrap: "wrap",
                    minHeight: 24,
                  }}
                >
                  {topSeat.enginesInPlay.map((engineId, idx) => (
                    <HarborPiece
                      key={`far-${engineId}-${idx}`}
                      id={engineId}
                      name={cardMap.get(engineId)?.name ?? engineId}
                      kind="engine"
                    />
                  ))}
                </div>

                {activeStep ? (
                  <div
                    role="status"
                    aria-label={`Active step ${clampedStepIdx + 1} of ${steps.length}: ${activeStep.cardName}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "5px 10px",
                      borderRadius: 999,
                      background: "rgba(8, 17, 26, 0.74)",
                      border: "1px solid rgba(255, 217, 146, 0.48)",
                      backdropFilter: "blur(4px)",
                    }}
                  >
                    <span className="ptf-mono" style={{ fontSize: 11, color: "#ffd992" }}>
                      T{currentTurn?.turnNumber ?? 1} · {clampedStepIdx + 1}/{steps.length}
                    </span>
                    <HarborPiece
                      id={activeStep.cardId}
                      name={activeStep.cardName}
                      kind={cardMap.get(activeStep.cardId)?.type === "engine" ? "engine" : "action"}
                    />
                  </div>
                ) : (
                  <div
                    role="status"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      padding: "4px 10px",
                      borderRadius: 999,
                      background: "rgba(8, 17, 26, 0.68)",
                      border: "1px solid rgba(148, 179, 206, 0.28)",
                      fontSize: 12,
                    }}
                  >
                    Turn {currentTurn?.turnNumber ?? 1} · No card played (+3 Coin banked)
                  </div>
                )}

                <div
                  aria-label="Near quay engines in play"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    flexWrap: "wrap",
                    minHeight: 24,
                  }}
                >
                  {bottomSeat.enginesInPlay.map((engineId, idx) => (
                    <HarborPiece
                      key={`near-${engineId}-${idx}`}
                      id={engineId}
                      name={cardMap.get(engineId)?.name ?? engineId}
                      kind="engine"
                    />
                  ))}
                </div>
              </div>

              <CaptainQuay
                seat={bottomSeat.seat}
                name={`${bottomSeat.seat === 1 ? "Captain Sable" : "Captain Rook"} · ${ARCHETYPE_META[bottomSeat.archetype].label}`}
                cargo={bottomSeat.cargo}
                coin={bottomSeat.coin}
                deck={bottomSeat.deckCount}
                hand={bottomSeat.handCount}
                goal={winCargo}
                near={true}
                label={`${currentTurn?.activeSeat === 1 ? "NEAR QUAY · ACTIVE" : "NEAR QUAY"}${bottomSeat.discardCount > 0 ? ` · Discard ${bottomSeat.discardCount}` : ""}`}
              />
            </div>
          </div>

          {/* Step Selector & Selected Card Rule/Effects Inspector (outside playmat) */}
          {(() => {
            const activeCardDef = activeStep ? cardMap.get(activeStep.cardId) : undefined;
            const hasTideLedgerTrigger = activeStep
              ? activeStep.triggeredEffects.some(
                  (e) => e.kind === "engine_trigger" && e.sourceCardId === "tide_ledger",
                )
              : false;
            return (
              <div
                aria-label="Turn step selector and card details"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: "rgba(10, 19, 30, 0.88)",
                  border: "1px solid rgba(148, 179, 206, 0.22)",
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
                    aria-label={`Turn ${currentTurn?.turnNumber ?? 1} played steps`}
                    style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                  >
                    <span className="ptf-channel-pill ptf-mono">
                      Turn {currentTurn?.turnNumber ?? 1}/{catalog?.turnCap ?? 12}
                    </span>
                    <span className="ptf-channel-pill">
                      {trace.rulesVersion === "patched"
                        ? "Patched"
                        : activeEntry.isSample
                          ? "Sample"
                          : "Baseline"}
                    </span>
                    {steps.length > 0 ? (
                      steps.map((step, idx) => (
                        <button
                          key={`${step.eventSeq}-${idx}`}
                          type="button"
                          className="ptf-btn ptf-btn-sm"
                          aria-pressed={idx === clampedStepIdx}
                          onClick={() => setSelectedStepIdx(idx)}
                          style={
                            idx === clampedStepIdx
                              ? {
                                  borderColor: "rgba(255, 217, 146, 0.85)",
                                  background: "rgba(255, 217, 146, 0.16)",
                                  color: "#ffe7b8",
                                }
                              : undefined
                          }
                        >
                          <span className="ptf-mono" style={{ opacity: 0.75, marginRight: 4 }}>
                            {idx + 1}.
                          </span>
                          {step.cardName}
                        </button>
                      ))
                    ) : (
                      <span style={{ fontSize: 12, opacity: 0.82 }}>
                        No cards played — banked +3 Coin.
                      </span>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                    <span
                      data-testid="vgpu-status"
                      className="ptf-mono"
                      style={{ fontSize: 11, opacity: 0.7 }}
                    >
                      {vgpuMode === "webgpu_active"
                        ? "vGPU WebGPU Active"
                        : vgpuMode === "fallback_no_webgpu"
                          ? "2D SVG Fallback"
                          : "Initializing Renderer"}
                    </span>
                    {onJumpToPatch ? (
                      <Button
                        className="ptf-btn ptf-btn-sm"
                        onClick={onJumpToPatch}
                        style={{ flexShrink: 0 }}
                      >
                        Inspect Patch
                      </Button>
                    ) : null}
                  </div>
                </div>

                {activeStep ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ color: "#ffd992" }}>{activeStep.cardName}</strong>
                      {activeCardDef ? (
                        <span className="ptf-mono" style={{ fontSize: 11, opacity: 0.8 }}>
                          {activeCardDef.type} · Cost {activeCardDef.cost}
                          {activeCardDef.cargo > 0 ? ` · +${activeCardDef.cargo} Cargo` : ""}
                        </span>
                      ) : null}
                      {activeStep.cargoDelta !== 0 ? (
                        <span className="ptf-channel-pill ptf-mono">
                          {activeStep.cargoDelta > 0 ? `+${activeStep.cargoDelta}` : activeStep.cargoDelta} Cargo
                        </span>
                      ) : null}
                      {activeStep.coinDelta !== 0 ? (
                        <span className="ptf-channel-pill ptf-mono">
                          {activeStep.coinDelta > 0 ? `+${activeStep.coinDelta}` : activeStep.coinDelta} Coin
                        </span>
                      ) : null}
                      {activeStep.drawDelta > 0 ? (
                        <span className="ptf-channel-pill ptf-mono">
                          +{activeStep.drawDelta} Draw
                        </span>
                      ) : null}
                      {activeStep.totalRefundCoin > 0 ? (
                        <span className="ptf-chip-refund">
                          <CoinIcon size={11} /> Coin Refund +{activeStep.totalRefundCoin}
                          {hasTideLedgerTrigger && activeStep.totalTriggerDraw === 0
                            ? " (Unchanged)"
                            : ""}
                        </span>
                      ) : null}
                      {activeStep.totalTriggerDraw > 0 ? (
                        <span className="ptf-chip-draw">
                          <DrawIcon size={11} /> Bonus Draw +{activeStep.totalTriggerDraw} Card (Hand refills)
                        </span>
                      ) : hasTideLedgerTrigger ? (
                        <span className="ptf-chip-nodraw">
                          <DrawIcon size={11} /> +0 Bonus Draw (Lost draw · Refund kept, hand not refilled)
                        </span>
                      ) : null}
                    </div>
                    {activeCardDef?.rulesText ? (
                      <div style={{ fontSize: 12, lineHeight: 1.4, opacity: 0.92 }}>
                        <strong style={{ opacity: 0.78 }}>Rule:</strong> {activeCardDef.rulesText}
                      </div>
                    ) : null}
                    {activeStep.note && activeStep.note !== activeCardDef?.rulesText ? (
                      <div style={{ fontSize: 12, lineHeight: 1.4, opacity: 0.84 }}>
                        <strong style={{ opacity: 0.78 }}>Effect:</strong> {activeStep.note}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, lineHeight: 1.4, opacity: 0.86 }}>
                    {trace.highlightSummary}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Keyboard-Accessible Turn Scrubber (@ui-sdk/react/slider + Button) */}
          <div className="ptf-playback-bar">
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Button
                className="ptf-btn ptf-btn-sm"
                disabled={turnIdx <= 0}
                onClick={() => {
                  setIsPlaying(false);
                  setTurnIdx((t) => Math.max(0, t - 1));
                  setSelectedStepIdx(0);
                }}
              >
                Prev
              </Button>
              <Button
                className="ptf-btn ptf-btn-sm ptf-btn-primary"
                onClick={() => {
                  if (turnIdx >= trace.turns.length - 1) {
                    setTurnIdx(0);
                    setSelectedStepIdx(0);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying((p) => !p);
                  }
                }}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
                {isPlaying ? "Pause" : "Play"}
              </Button>
              <Button
                className="ptf-btn ptf-btn-sm"
                disabled={turnIdx >= trace.turns.length - 1}
                onClick={() => {
                  setIsPlaying(false);
                  setTurnIdx((t) => Math.min(trace.turns.length - 1, t + 1));
                  setSelectedStepIdx(0);
                }}
              >
                Next
              </Button>
            </div>

            <Slider
              min={0}
              max={Math.max(0, trace.turns.length - 1)}
              step={1}
              value={turnIdx}
              onValueChange={(v) => {
                setIsPlaying(false);
                setTurnIdx(typeof v === "number" ? v : v[0] ?? 0);
                setSelectedStepIdx(0);
              }}
              className="ptf-slider"
              aria-label="Scrub match replay turn"
            >
              <SliderControl className="ptf-slider-control">
                <SliderTrack className="ptf-slider-track">
                  <SliderIndicator className="ptf-slider-indicator" />
                  <SliderThumb
                    aria-label="Replay turn"
                    className="ptf-slider-thumb"
                  />
                </SliderTrack>
              </SliderControl>
            </Slider>

            <span className="ptf-mono" style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--pf-ink-soft)" }}>
              Turn {currentTurn?.turnNumber ?? 1} / {trace.turns.length}
            </span>
          </div>

          <div className="ptf-provenance-strip">
            <span>
              <strong>Provenance:</strong> {provenanceLabel}
            </span>
            <span>{botCaveatShort}</span>
          </div>
        </TabsPanel>

        {enableLocalInteractivePlay && (
          <TabsPanel value="local-turn" className="ptf-section-body">
            <a href="/table">Open full table</a>
            <LocalInteractiveBoard activePatch={activePatch} />
          </TabsPanel>
        )}
        <TabsPanel value="codex" className="ptf-section-body">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: "0.82rem", color: "var(--pf-ink-soft)" }}>
              Each guild deck has <strong>12 cards</strong> (2 copies × 6 unique cards). Gain{" "}
              <strong>+3 Coin</strong> and draw <strong>1 card</strong> each turn; first to{" "}
              <strong>{winCargo} Cargo</strong> wins.
            </div>
            <SegmentedControl
              aria-label="Filter guild cards"
              value={codexFilter}
              onValueChange={(v) => {
                if (v) setCodexFilter(v);
              }}
              className="ptf-seg"
            >
              <SegmentedControlIndicator className="ptf-seg-indicator" />
              <SegmentedControlItem value="all" className="ptf-seg-item">All 18</SegmentedControlItem>
              <SegmentedControlItem value="smuggler" className="ptf-seg-item">Smuggler</SegmentedControlItem>
              <SegmentedControlItem value="merchant" className="ptf-seg-item">Merchant</SegmentedControlItem>
              <SegmentedControlItem value="dockwarden" className="ptf-seg-item">Dockwarden</SegmentedControlItem>
            </SegmentedControl>
          </div>
          <div className="ptf-codex-grid">
            {codexCards.map((card) => (
              <HarborCard
                key={card.id}
                card={card}
                variant="codex"
                patchedFields={patchedFieldMap.get(card.id)}
              />
            ))}
          </div>
        </TabsPanel>
      </Tabs>
    </section>
  );
}
