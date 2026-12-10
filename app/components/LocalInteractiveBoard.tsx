"use client";

import React, { useCallback, useMemo, useState, useRef } from "react";
import { Button } from "@ui-sdk/react/button";
import { flushSync } from "react-dom";
import { flyCard } from "./motion/fly-card";
import { useHarborDrag } from "./motion/useHarborDrag";
import "./harbor-table.css";
import "./harbor-fan.css";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  createInteractiveSession,
  DEFAULT_DEMO_SEED,
  endHumanTurnAndResolveOpponent,
  getLegalPlays,
  playCardFromHand,
  type InteractivePlayState,
  type LegalCardPlay,
} from "@/game/play-adapter";
import type { BalancePatch, CardDefinition, ReplayEvent } from "@/shared/contracts";
import {
  PlayEffectBurst,
  usePrefersReducedMotion,
} from "./motion";
import { HarborCard } from "./HarborCard";
import { CaptainQuay, HarborPiece } from "./CaptainQuay";
import { HarborVgpuCanvas, type HarborVgpuState, type VgpuRuntimeMode } from "./HarborVgpuCanvas";
import { ArchetypeGlyph, CargoIcon, CoinIcon, DrawIcon } from "./icons";
import { ARCHETYPE_META, applyPatchToCards } from "./ui-helpers";

/**
 * Explicit draw 1 -> 0 hypothesis patch used for local interactive side-by-side comparison.
 * Never relies on game/play-adapter's default triggersPerTurn cap (a different candidate patch).
 */
const FILM_DRAW_PATCH: BalancePatch = {
  patchId: "local-compare-tide-ledger-draw-0",
  title: "Remove Tide Ledger Trigger Draw (1 -> 0)",
  rationale:
    "Keeps Tide Ledger's +2 Coin refund identity intact while removing the +1 bonus card draw so Contraband chains no longer self-refill.",
  edits: [
    {
      cardId: "tide_ledger",
      field: "draw",
      from: 1,
      to: 0,
    },
  ],
};

interface LocalBurstData {
  readonly triggerKey: string;
  readonly cardId: string;
  readonly archetype: "smuggler" | "merchant" | "dockwarden";
  readonly cardKind: "engine" | "action";
  readonly activeSeat: 1 | 2;
  readonly cargoDelta: number;
  readonly coinRefund: number;
  readonly bonusDraw: number;
  readonly drawSuppressed: boolean;
  readonly comboBonus: number;
  readonly taxCoin: number;
  readonly deckDrawCount: number;
}

interface PlayedTurnCard {
  readonly seq: number;
  readonly cardId: string;
  readonly cargoDelta: number;
  readonly coinRefund: number;
  readonly bonusDraw: number;
  readonly drawSuppressed: boolean;
  readonly note: string;
}

export interface LocalInteractiveBoardProps {
  readonly activePatch?: BalancePatch | null;
}

/**
 * Local-lab-only legal-turn interactive Harbor Guild board backed by `game/play-adapter.ts`.
 * Explicitly gated off in recorded replay mode and never mounted in the public read-only showcase.
 */
export function LocalInteractiveBoard({ activePatch }: LocalInteractiveBoardProps) {
  const reducedMotion = usePrefersReducedMotion();

  const comparisonPatch = useMemo<BalancePatch>(() => {
    if (activePatch && activePatch.edits.some((e) => e.cardId === "tide_ledger" && e.field === "draw")) {
      return activePatch;
    }
    return FILM_DRAW_PATCH;
  }, [activePatch]);

  const [rulesMode, setRulesMode] = useState<"baseline" | "patched">("baseline");
  const [session, setSession] = useState<InteractivePlayState>(() =>
    createInteractiveSession({
      seed: DEFAULT_DEMO_SEED,
      deckA: "smuggler",
      deckB: "dockwarden",
      rulesVersion: "baseline",
      patch: null,
      opponentBotPolicy: "greedy-tempo",
    }),
  );
  const [playedThisTurn, setPlayedThisTurn] = useState<PlayedTurnCard[]>([]);
  const [burst, setBurst] = useState<LocalBurstData | null>(null);
  React.useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => setBurst(null), reducedMotion ? 600 : 1240);
    return () => window.clearTimeout(timer);
  }, [burst, reducedMotion]);
  const tableRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const rulesMenuRef = useRef<HTMLDetailsElement>(null);
  const rulesTriggerRef = useRef<HTMLElement>(null);
  const busyRef = useRef(false);

  const closeRulesMenu = useCallback((restoreFocus = true) => {
    const menu = rulesMenuRef.current;
    const wasOpen = Boolean(menu?.open);
    if (menu) {
      menu.open = false;
    }
    if (restoreFocus && wasOpen) {
      rulesTriggerRef.current?.focus({ preventScroll: true });
      window.requestAnimationFrame(() => {
        const active = document.activeElement;
        if (
          rulesTriggerRef.current &&
          (!active || active === document.body || menu?.contains(active))
        ) {
          rulesTriggerRef.current.focus({ preventScroll: true });
        }
      });
    }
  }, []);

  React.useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const menu = rulesMenuRef.current;
      if (!menu?.open) return;
      if (event.target instanceof Node && !menu.contains(event.target)) {
        closeRulesMenu(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [closeRulesMenu]);
  const [busy, setBusy] = useState(false);
  const drawIntoHand = useCallback(async (count: number) => {
    const table=tableRef.current, layer=layerRef.current;
    const tray=table?.querySelector<HTMLElement>(".hg-hand"), deck=table?.querySelector<HTMLElement>("[data-zone=deck]");
    if (!table || !layer || !tray || !deck || !count) return;
    const slots=Array.from(tray.querySelectorAll<HTMLElement>(".hg-slot")).slice(-count);
    if(slots.length) tray.scrollLeft=tray.scrollWidth-tray.clientWidth;
    const faces=slots.map(s=>s.querySelector<HTMLElement>(".ptf-card")).filter((v):v is HTMLElement=>!!v);
    for(const face of faces) face.style.visibility="hidden";
    try { for(const face of faces) {
      await flyCard(layer,face,deck.getBoundingClientRect(),face.getBoundingClientRect(),"draw",reducedMotion);
      face.style.visibility="";
    }} finally { for(const face of faces) face.style.visibility=""; }
  },[reducedMotion]);
  const [lastBanner, setLastBanner] = useState<string>(
    "Your turn. Moor Tide Ledger, then play Contraband to trigger its refund.",
  );
  const [vgpuMode, setVgpuMode] = useState<VgpuRuntimeMode>("initializing");
  const [pointerUV, setPointerUV] = useState<[number, number]>([0.5, 0.5]);

  const startFreshSession = useCallback(
    (nextMode: "baseline" | "patched") => {
      const next = createInteractiveSession({
        seed: DEFAULT_DEMO_SEED,
        deckA: "smuggler",
        deckB: "dockwarden",
        rulesVersion: nextMode,
        patch: nextMode === "patched" ? comparisonPatch : null,
        opponentBotPolicy: "greedy-tempo",
      });
      setRulesMode(nextMode);
      setSession(next);
      setPlayedThisTurn([]);
      setBurst(null);
      setLastBanner(
        nextMode === "patched"
          ? "Patched rules active (Tide Ledger Draw: 1 -> 0, Seed #10001). Play Tide Ledger then Contraband cards to feel refund without hand refill."
          : "Baseline rules active (Tide Ledger Draw: 1, Seed #10001). Play Tide Ledger then Contraband cards to feel refund + hand refill.",
      );
    },
    [comparisonPatch],
  );

  const { patchedFieldMap } = useMemo(
    () => applyPatchToCards(session.cards, rulesMode === "patched" ? comparisonPatch : null),
    [session.cards, rulesMode, comparisonPatch],
  );

  const cardMap = useMemo(() => {
    const map = new Map<string, CardDefinition>();
    for (const c of session.cards) map.set(c.id, c);
    return map;
  }, [session.cards]);

  const legalPlays = useMemo<LegalCardPlay[]>(() => getLegalPlays(session), [session]);

  const p1 = session.seats[0];
  const p2 = session.seats[1];

  const handlePlayHandCard = useCallback(
    async (play: LegalCardPlay, fromRect?: DOMRect) => {
      if (busyRef.current || !play.legal || session.winnerSeat !== null) return;
      const result = playCardFromHand(session, play.handIndex);
      if (!result.ok) {
        setLastBanner(result.error ?? "Illegal play.");
        return;
      }

      const events: readonly ReplayEvent[] = result.newEvents;
      const primary = events[0];
      const seq = primary?.seq ?? result.state.eventSeq;

      let cargoDelta = 0;
      let coinRefund = 0;
      let bonusDraw = 0;
      let comboBonus = 0;
      let taxCoin = 0;
      let tideTriggered = false;

      for (const ev of events) {
        if (ev.seat === 1) {
          cargoDelta += ev.cargoDelta;
        }
        if (ev.kind === "combo_bonus") {
          comboBonus += ev.cargoDelta;
        }
        if (ev.kind === "tax") {
          taxCoin += Math.abs(ev.coinDelta);
        }
        if (ev.kind === "engine_trigger") {
          if (ev.coinDelta > 0) coinRefund += ev.coinDelta;
          if (ev.drawDelta > 0) bonusDraw += ev.drawDelta;
          if (ev.cardId === "tide_ledger" || ev.sourceCardId === "tide_ledger") {
            tideTriggered = true;
          }
        }
      }

      const drawSuppressed = tideTriggered && coinRefund > 0 && bonusDraw === 0;
      const deckDrawCount = result.drawnCards.length;

      busyRef.current=true; setBusy(true);
      try {
      const table=tableRef.current, layer=layerRef.current;
      const el=table?.querySelector<HTMLElement>(`[data-index="${play.handIndex}"] .ptf-card`);
      const dest=table?.querySelector<HTMLElement>(`[data-zone="${play.card.type}"]`);
      if(el && dest && layer) {
        el.style.visibility="hidden";
        try { await flyCard(layer,el,fromRect ?? el.getBoundingClientRect(),dest.getBoundingClientRect(),"play",reducedMotion); }
        finally {el.style.visibility="";}
      }
      if (!table?.isConnected) return;
      flushSync(() => {setSession(result.state); setInspected(null);});
      setPlayedThisTurn((prev) => [
        ...prev,
        {
          seq,
          cardId: play.card.id,
          cargoDelta,
          coinRefund,
          bonusDraw,
          drawSuppressed,
          note: events.map((e) => e.note).join(" "),
        },
      ]);

      setBurst({
        triggerKey: `local-${result.state.seed}-t${result.state.turnNumber}-s${seq}`,
        cardId: play.card.id,
        archetype: play.card.archetype,
        cardKind: play.card.type,
        activeSeat: 1,
        cargoDelta,
        coinRefund,
        bonusDraw,
        drawSuppressed,
        comboBonus,
        taxCoin,
        deckDrawCount,
      });

      await drawIntoHand(deckDrawCount);

      const summaryParts = [events[0]?.note ?? `Played ${play.card.name}.`];
      if (coinRefund > 0 && bonusDraw > 0) {
        summaryParts.push(`Tide Ledger: +${coinRefund} Coin Refund & +${bonusDraw} Bonus Draw (hand refilled).`);
      } else if (drawSuppressed) {
        summaryParts.push(`Patched Tide Ledger: +${coinRefund} Coin Refund kept, +0 Bonus Draw (hand NOT refilled).`);
      }
      if (result.state.winnerSeat !== null) {
        summaryParts.push(`Winner: ${ARCHETYPE_META[result.state.winnerArchetype!].label}!`);
      }
      setLastBanner(summaryParts.join(" "));
      } finally { busyRef.current=false; setBusy(false); }
    },
    [session, drawIntoHand, reducedMotion],
  );

  const handleEndTurn = useCallback(async () => {
    if (busyRef.current || session.winnerSeat !== null) return;
    const res = endHumanTurnAndResolveOpponent(session);
    if (!res.ok) {
      setLastBanner(res.error ?? "Unable to advance turn.");
      return;
    }
    busyRef.current=true; setBusy(true);
    try {
    flushSync(() => {setSession(res.state); setInspected(null);});
    setPlayedThisTurn([]);

    const oppPlays = res.opponentEvents.filter((e) => e.kind === "play_card");
    const lastOppPlay = oppPlays[oppPlays.length - 1];
    if (lastOppPlay && lastOppPlay.cardId) {
      const oppCard = cardMap.get(lastOppPlay.cardId);
      setBurst({
        triggerKey: `local-opp-${res.state.seed}-s${lastOppPlay.seq}`,
        cardId: lastOppPlay.cardId,
        archetype: oppCard?.archetype ?? res.state.seats[1].archetype,
        cardKind: oppCard?.type ?? "action",
        activeSeat: 2,
        cargoDelta: res.opponentEvents.reduce((acc, ev) => acc + (ev.seat === 2 ? Math.max(0, ev.cargoDelta) : 0), 0),
        coinRefund: 0,
        bonusDraw: 0,
        drawSuppressed: false,
        comboBonus: 0,
        taxCoin: res.opponentEvents.reduce((acc, ev) => acc + (ev.kind === "tax" ? Math.abs(ev.coinDelta) : 0), 0),
        deckDrawCount: 0,
      });
    }

    const drewStart = res.nextTurnStartEvents.find((e) => e.kind === "draw");
    if (drewStart) await drawIntoHand(drewStart.drawDelta);

    const oppSummary =
      oppPlays.length > 0
        ? `Bot played ${oppPlays.map((e) => e.cardName ?? e.cardId).join(" -> ")}.`
        : "Bot passed.";
    setLastBanner(
      res.state.winnerSeat !== null
        ? `${oppSummary} Match finished: ${ARCHETYPE_META[res.state.winnerArchetype!].label} wins.`
        : `${oppSummary} Turn ${res.state.turnNumber} begins (+${res.state.turnCoinGain} Coin, drew 1 card).`,
    );
    } finally {busyRef.current=false; setBusy(false);}
  }, [session, cardMap, drawIntoHand]);

  const vgpuScene: HarborVgpuState = useMemo(
    () => ({
      p1Cargo: p1.cargo,
      p2Cargo: p2.cargo,
      winCargo: session.winCargo,
      activeCoin: p1.coin,
      maxCoin: session.maxCoin,
      selectedStepNorm: playedThisTurn.length > 0 ? Math.min(1, playedThisTurn.length / 4) : 0.5,
      refundIntensity: burst ? Math.min(1, burst.coinRefund / 2) : 0,
      cargoBurst: burst ? Math.min(1, Math.max(0, burst.cargoDelta) / 3) : 0,
      drawBurst: burst ? Math.min(1, Math.max(0, burst.bonusDraw + burst.deckDrawCount) / 2) : 0,
      engineActive: p1.enginesInPlay.length > 0,
      guildShaderIndex: ARCHETYPE_META[p1.archetype].shaderIndex,
      isPatched: rulesMode === "patched",
      pointerU: pointerUV[0],
      pointerV: pointerUV[1],
    }),
    [p1, p2, session.winCargo, session.maxCoin, playedThisTurn.length, burst, rulesMode, pointerUV],
  );

  const p1Guild = ARCHETYPE_META[p1.archetype];
  const p2Guild = ARCHETYPE_META[p2.archetype];
  const lastAction = playedThisTurn.filter(item => cardMap.get(item.cardId)?.type === "action").at(-1);
  const engine = p1.enginesInPlay.at(-1);
  const [inspected, setInspected] = useState<number | null>(null);
  const inspectedPlay = inspected === null ? undefined : legalPlays[inspected];
  const isFinished = session.winnerSeat !== null;
  const handleDragPlay = useCallback(
    (index: number, from: DOMRect) => {
      const play = legalPlays[index];
      if (play?.legal) void handlePlayHandCard(play, from);
    },
    [legalPlays, handlePlayHandCard],
  );
  const { bind: bindDrag } = useHarborDrag({
    layerRef,
    fieldRef,
    disabled: busy || isFinished,
    onPlay: handleDragPlay,
  });
  const face = (id: string, badge?: string) => {
    const card = cardMap.get(id);
    return card ? <HarborCard card={card} variant="arena" patchedFields={patchedFieldMap.get(id)} stepBadge={badge}/> : null;
  };
  return (
    <section className="hg-table-shell" aria-label="Harbor Guild local table" data-testid="local-interactive-board">
      <header className="hg-marquee">
        <div><small>THE TWILIGHT QUAYS · TABLE 01</small><h2>Harbor Guild</h2></div>
        <div className="hg-goal"><CargoIcon size={16}/> First to {session.winCargo} Cargo</div>
      </header>
      <div className="hg-controls">
        <span className="hg-objective">First to {session.winCargo} Cargo</span>
        <details
          ref={rulesMenuRef}
          className="hg-rules-menu"
          onKeyDown={e => {
            if (e.key === "Escape" && rulesMenuRef.current?.open) {
              e.preventDefault();
              e.stopPropagation();
              closeRulesMenu(true);
            }
          }}
        >
          <summary ref={rulesTriggerRef} className="hg-rules-trigger" aria-label="Local rules and reset">
            <span>{rulesMode === "patched" ? "Rules · Patched" : "Rules · Base"}</span>
          </summary>
          <div className="hg-rules-panel">
            <p className="hg-rules-note">Objective: {session.winCargo} Cargo</p>
            <SegmentedControl
              className="ptf-seg"
              aria-label="Local rules"
              value={rulesMode}
              onValueChange={v => {
                if (!busyRef.current && (v === "baseline" || v === "patched")) {
                  setInspected(null);
                  startFreshSession(v);
                  closeRulesMenu(true);
                }
              }}
            >
              <SegmentedControlIndicator className="ptf-seg-indicator"/>
              <SegmentedControlItem className={rulesMode === "baseline" ? "ptf-seg-item is-selected" : "ptf-seg-item"} value="baseline">Baseline · Draw 1</SegmentedControlItem>
              <SegmentedControlItem className={rulesMode === "patched" ? "ptf-seg-item is-selected" : "ptf-seg-item"} value="patched">Patched · Draw 0</SegmentedControlItem>
            </SegmentedControl>
            <div className="hg-rules-actions">
              <Button
                className="hg-reset"
                data-testid="local-reset-turn-btn"
                disabled={busy}
                onClick={() => {
                  if (busyRef.current) return;
                  setInspected(null);
                  startFreshSession(rulesMode);
                  closeRulesMenu(true);
                }}
              >
                Reset table
              </Button>
            </div>
          </div>
        </details>
      </div>
      <div className="hg-table ptf-arena-board-local" ref={tableRef} data-busy={busy} onPointerMove={e => { const r=e.currentTarget.getBoundingClientRect(); setPointerUV([(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]); }}>
        
        
        <CaptainQuay
          seat={2}
          name="Captain Rook"
          label={`${p2Guild.shortLabel} · BOT`}
          cargo={p2.cargo}
          coin={p2.coin}
          deck={p2.deck.length}
          hand={p2.hand.length}
          goal={session.winCargo}
        />
        <div className="hg-water hg-open-mat" ref={fieldRef}>
            <picture className="hg-mat-picture" aria-hidden="true">
          <source type="image/webp" srcSet="/art/arena-playmat-960.webp 960w, /art/arena-playmat-1440.webp 1440w, /art/arena-playmat-1920.webp 1920w" sizes="100vw"/>
          <img src="/art/arena-playmat-1440.jpg" alt="" width="1440" height="810"/>
        </picture>
            <div className="hg-localized-flow" data-active-flow={Boolean(burst)}><HarborVgpuCanvas scene={vgpuScene} onModeChange={setVgpuMode}/></div>
          <div className="hq-token" data-zone="engine" data-empty={!engine || undefined}>
            {engine ? <HarborPiece id={engine} name={cardMap.get(engine)?.name ?? engine} kind="engine"/> : <span className="hq-token-empty" aria-label="Engine berth open">Engine berth</span>}
          </div>
          <div className="hg-tide" aria-label={`Turn ${session.turnNumber} of ${session.turnCap}`}>
            <small>TURN</small>
            <b>{String(session.turnNumber).padStart(2, "0")}</b>
            <small>OF {session.turnCap}</small>
          </div>
          <div className="hq-token" data-zone="action" data-empty={!lastAction || undefined}>
            {lastAction ? <HarborPiece id={lastAction.cardId} name={cardMap.get(lastAction.cardId)?.name ?? lastAction.cardId} kind="action"/> : <span className="hq-token-empty" aria-label="Action channel open">Action channel</span>}
          </div>
          {burst && <PlayEffectBurst {...burst} reducedMotion={reducedMotion}/>}
        </div>
        <CaptainQuay
          seat={1}
          name="Captain Sable"
          label={`${p1Guild.shortLabel} · YOU`}
          cargo={p1.cargo}
          coin={p1.coin}
          deck={p1.deck.length}
          hand={p1.hand.length}
          goal={session.winCargo}
          near
          live
        >
          <div className="hg-hand ptf-local-hand-tray" style={{ "--fan-n": legalPlays.length } as React.CSSProperties} aria-label="Your hand" data-testid="local-interactive-hand">
            {legalPlays.map((p, i) => {
              const n = legalPlays.length;
              const pos = n > 1 ? (2 * i) / (n - 1) - 1 : 0;
              const fanStyle = { "--fan-pos": pos, "--fan-abs": Math.abs(pos), "--fan-i": i, "--fan-n": n } as React.CSSProperties;
              return (
                <div className="hg-slot" key={`${p.card.id}-${i}`} data-index={i} data-legal={p.legal} data-inspected={inspected === i} style={fanStyle}>
                  <Button {...bindDrag(i, p.legal)} className="hg-inspect-card" aria-label={`Inspect ${p.card.name}, ${p.card.cost} coin. ${p.legal ? "Playable" : p.reason}. ${p.card.rulesText}`} aria-pressed={inspected === i} onFocus={() => !busy && setInspected(i)} onPointerEnter={e => {if (e.pointerType === "mouse" && !busy) setInspected(i);}} onClick={() => !busy && !busyRef.current && setInspected(i)}>{face(p.card.id, p.legal ? "READY" : "LOCKED")}</Button>
                </div>
              );
            })}
          </div>
        </CaptainQuay>
        <div ref={layerRef} className="hg-flight-layer" aria-hidden="true"/>
      </div>
      <div className="hg-command">
        <div className="hg-inspection"><strong>{inspectedPlay?.card.name ?? "Captain’s orders"}</strong><span>{inspectedPlay ? `${inspectedPlay.card.rulesText} ${inspectedPlay.legal ? "" : inspectedPlay.reason ?? "Unavailable."}` : "Drag a card onto the water, or select it and choose Play. Engines stay moored; actions resolve once."}</span></div>
        <div className="hg-buttons">
          <Button className="hg-play" disabled={busy || isFinished || !inspectedPlay?.legal} data-testid="local-play-card" onClick={() => inspectedPlay && void handlePlayHandCard(inspectedPlay)}>Play {inspectedPlay?.card.name ?? "card"}</Button>
          <Button className="hg-end" disabled={busy || isFinished} data-testid="local-end-turn-btn" onClick={handleEndTurn}>End turn</Button>
        </div>
      </div>
      <p className="hg-log" role="status">{lastBanner}</p>
      <footer className="hg-foot">LOCAL MATCH · SEED {session.seed} <span>{vgpuMode==="webgpu_active"?"vGPU water":"2D water"}</span></footer>
    </section>
  );
}
