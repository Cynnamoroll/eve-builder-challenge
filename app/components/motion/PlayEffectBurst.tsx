"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  ARCHETYPE_MOTION_PALETTE,
  type MotionArchetype,
  type MotionCardKind,
  type SignatureEffectKind,
  resolveSignatureEffect,
  usePrefersReducedMotion,
} from "./types";
import "./motion.css";

export interface PlayEffectBurstProps {
  /** Monotonic or unique event key (e.g. `${trace.matchId}-t${turn}-s${seq}`). Empty string suppresses burst. */
  readonly triggerKey: string;
  readonly cardId: string;
  readonly archetype: MotionArchetype;
  readonly cargoDelta: number;
  readonly coinRefund: number;
  readonly bonusDraw: number;
  /** True when a patched engine (e.g. Tide Ledger draw=0) keeps refund but suppresses bonus hand draw */
  readonly drawSuppressed?: boolean;
  readonly reducedMotion?: boolean;
  /** Optional active berth orientation: 1 = bottom Player Berth (default), 2 = top Opponent Berth */
  readonly activeSeat?: 1 | 2;
  /** Optional card kind for subtle mooring vs action framing */
  readonly cardKind?: MotionCardKind;
  /** Optional combo bonus Cargo portion (e.g. Night Skiff +2 Contraband chain) */
  readonly comboBonus?: number;
  /** Optional rival Coin taxed (e.g. Harbor Chain / Patrol Cutter) */
  readonly taxCoin?: number;
  /** Optional explicit deck -> hand draw count to show card-slip flights even without engine trigger */
  readonly deckDrawCount?: number;
  /** Optional normalized focal position inside quiet central basin (0..1) */
  readonly originX?: number;
  readonly originY?: number;
  readonly onComplete?: () => void;
}

const FULL_DURATION_MS = 1360;
const REDUCED_DURATION_MS = 820;

interface ActiveBurstState {
  readonly key: string;
  readonly cardId: string;
  readonly archetype: MotionArchetype;
  readonly signature: SignatureEffectKind;
  readonly cargoDelta: number;
  readonly coinRefund: number;
  readonly bonusDraw: number;
  readonly drawSuppressed: boolean;
  readonly activeSeat: 1 | 2;
  readonly comboBonus: number;
  readonly taxCoin: number;
  readonly deckDrawCount: number;
  readonly originX: number;
  readonly originY: number;
}

function getSignatureLabel(
  signature: SignatureEffectKind,
  cargoDelta: number,
  comboBonus: number,
  drawSuppressed: boolean,
): string {
  switch (signature) {
    case "tide_ledger":
      return drawSuppressed ? "Tide Ledger · Refund Only" : "Tide Ledger · Ink & Stamp";
    case "night_skiff":
      return comboBonus > 0 || cargoDelta >= 3 ? "Night Skiff · Combo Wake" : "Night Skiff · Harbor Wake";
    case "bribe_dockmaster":
      return "Bribe Dockmaster · Port Seal";
    case "customs_house":
      return "Customs House · Brass Scales";
    case "spice_barge":
      return "Spice Barge · Cedar Hold";
    case "harbor_chain":
      return "Harbor Chain · Iron Boom";
    case "patrol_cutter":
      return "Patrol Cutter · Beacon Sweep";
    case "guild_smuggler":
      return "Smuggler Contraband";
    case "guild_merchant":
      return "Merchant Trade";
    case "guild_dockwarden":
      return "Dockwarden Patrol";
  }
}

function SignatureArtworkSvg({
  burst,
  reduced,
  uid,
}: {
  readonly burst: ActiveBurstState;
  readonly reduced: boolean;
  readonly uid: string;
}) {
  const palette = ARCHETYPE_MOTION_PALETTE[burst.archetype];
  const cx = Math.round(140 + Math.max(0.15, Math.min(0.85, burst.originX)) * 440);
  const cy = Math.round(52 + Math.max(0.2, Math.min(0.8, burst.originY)) * 180);
  const showLedgerTriggerOverlay =
    burst.signature !== "tide_ledger" && (burst.coinRefund > 0 || burst.drawSuppressed);
  const isComboWake = burst.comboBonus > 0 || burst.cargoDelta >= 3;

  const amberGlowId = `${uid}-amber`;
  const tealGlowId = `${uid}-teal`;
  const wakeStrokeId = `${uid}-wake`;
  const beamGradId = `${uid}-beam`;

  return (
    <svg
      className="pfm-burst-svg"
      viewBox="0 0 720 300"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={amberGlowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffd788" stopOpacity="0.65" />
          <stop offset="55%" stopColor="#e8913a" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#e8913a" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={tealGlowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#9bf6ea" stopOpacity="0.65" />
          <stop offset="55%" stopColor="#2bb6a3" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#2bb6a3" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={wakeStrokeId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffdca0" stopOpacity="0.1" />
          <stop offset="45%" stopColor="#f5c673" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#fff6de" stopOpacity="0.98" />
        </linearGradient>
        <linearGradient id={beamGradId} x1="0" y1="0.5" x2="1" y2="0.5">
          <stop offset="0%" stopColor="#7cf0e0" stopOpacity="0.52" />
          <stop offset="65%" stopColor="#2bb6a3" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#2bb6a3" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Primary Signature Effect by Card */}
      {burst.signature === "tide_ledger" ? (
        <g>
          <circle cx={cx} cy={cy} r="92" fill={`url(#${amberGlowId})`} />
          {/* Calligraphic double-ink tide flourish */}
          <path
            d={`M ${cx - 165} ${cy + 18} C ${cx - 95} ${cy - 44}, ${cx - 18} ${cy + 48}, ${cx + 52} ${cy - 18} S ${cx + 135} ${cy + 22}, ${cx + 178} ${cy - 12}`}
            fill="none"
            stroke="#f5e6c8"
            strokeWidth="3.2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          <path
            d={`M ${cx - 145} ${cy + 32} C ${cx - 72} ${cy - 22}, ${cx + 4} ${cy + 58}, ${cx + 80} ${cy - 2} S ${cx + 148} ${cy + 26}, ${cx + 186} ${cy + 2}`}
            fill="none"
            stroke="#e8913a"
            strokeWidth="2.2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw-delayed"}
          />
          {/* Wax Ledger Stamp */}
          <g transform={`translate(${cx}, ${cy})`} className={reduced ? undefined : "pfm-stamp-drop"}>
            <circle r="34" fill="#7f221d" stroke="#f7c873" strokeWidth="2.6" />
            <circle r="27" fill="none" stroke="#f5e6c8" strokeWidth="1.2" strokeDasharray="3 3" />
            <path d="M -14 3 Q -7 -7 0 3 T 14 3" fill="none" stroke="#ffdf9e" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M -11 10 Q -5 3 0 10 T 11 10" fill="none" stroke="#f5e6c8" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="0" cy="-11" r="3.4" fill="#ffdf9e" />
          </g>
        </g>
      ) : null}

      {burst.signature === "night_skiff" ? (
        <g>
          {/* Twin V-wake water foam curves cutting diagonally through the dusk harbor */}
          <path
            d={`M ${cx - 190} ${cy + 44} Q ${cx - 45} ${cy + 28}, ${cx + 150} ${cy - 26}`}
            fill="none"
            stroke={`url(#${wakeStrokeId})`}
            strokeWidth={isComboWake ? "4.2" : "3"}
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          <path
            d={`M ${cx - 172} ${cy + 62} Q ${cx - 25} ${cy + 46}, ${cx + 144} ${cy - 10}`}
            fill="none"
            stroke="#8ed8df"
            strokeOpacity="0.78"
            strokeWidth="2.2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw-delayed"}
          />
          {isComboWake ? (
            <path
              d={`M ${cx - 140} ${cy + 74} Q ${cx} ${cy + 58}, ${cx + 158} ${cy + 4}`}
              fill="none"
              stroke="#ffd47d"
              strokeOpacity="0.88"
              strokeWidth="2.4"
              strokeDasharray="10 6"
              strokeLinecap="round"
              className={reduced ? undefined : "pfm-stroke-draw-delayed"}
            />
          ) : null}
          {/* Gliding Skiff Bow Silhouette & Warm Lantern Point */}
          <g transform={`translate(${cx}, ${cy + 6})`} className={reduced ? undefined : "pfm-skiff-glide"}>
            <path d="M -38 8 L 28 -10 L 14 10 L -30 14 Z" fill="#182735" stroke="#f6c76c" strokeWidth="1.6" />
            <circle cx="29" cy="-10" r="14" fill={`url(#${amberGlowId})`} />
            <circle cx="29" cy="-10" r="4.5" fill="#fff2c2" />
          </g>
        </g>
      ) : null}

      {burst.signature === "bribe_dockmaster" ? (
        <g>
          <circle cx={cx} cy={cy} r="84" fill={`url(#${amberGlowId})`} />
          {/* Sliding coin pouch parapet arc */}
          <path
            d={`M ${cx - 150} ${cy + 26} Q ${cx - 42} ${cy - 34}, ${cx + 115} ${cy - 8}`}
            fill="none"
            stroke="#f5c667"
            strokeWidth="2.6"
            strokeDasharray="6 5"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          {/* Port Clearance Wax Seal & Brass Key */}
          <g transform={`translate(${cx + 10}, ${cy - 4})`} className={reduced ? undefined : "pfm-stamp-drop"}>
            <polygon
              points="0,-34 29,-17 29,17 0,34 -29,17 -29,-17"
              fill="#7c2a1f"
              stroke="#f6c86f"
              strokeWidth="2.4"
            />
            <circle cx="-7" cy="0" r="7" fill="none" stroke="#ffe5a3" strokeWidth="2.4" />
            <path d="M 0 0 H 18 M 12 0 V 6 M 17 0 V 5" stroke="#ffe5a3" strokeWidth="2.4" strokeLinecap="round" />
          </g>
        </g>
      ) : null}

      {burst.signature === "customs_house" ? (
        <g>
          <circle cx={cx} cy={cy} r="86" fill={`url(#${amberGlowId})`} />
          <g transform={`translate(${cx}, ${cy})`}>
            <line x1="0" y1="-26" x2="0" y2="28" stroke="#f6cf78" strokeWidth="3" strokeLinecap="round" />
            <line x1="-18" y1="28" x2="18" y2="28" stroke="#f6cf78" strokeWidth="3" strokeLinecap="round" />
            <g className={reduced ? undefined : "pfm-scale-tip"}>
              <line x1="-42" y1="-16" x2="42" y2="-16" stroke="#ffebb8" strokeWidth="2.8" strokeLinecap="round" />
              <path d="M -42 -16 L -50 6 H -34 Z" fill="none" stroke="#f6cf78" strokeWidth="1.8" />
              <path d="M 42 -16 L 34 6 H 50 Z" fill="none" stroke="#f6cf78" strokeWidth="1.8" />
            </g>
          </g>
        </g>
      ) : null}

      {burst.signature === "spice_barge" ? (
        <g>
          <path
            d={`M ${cx - 155} ${cy + 24} Q ${cx} ${cy - 18}, ${cx + 155} ${cy + 24}`}
            fill="none"
            stroke="#f5c667"
            strokeWidth="3.2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          <path
            d={`M ${cx - 125} ${cy + 40} Q ${cx} ${cy + 6}, ${cx + 125} ${cy + 40}`}
            fill="none"
            stroke="#fff0c4"
            strokeOpacity="0.72"
            strokeWidth="2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw-delayed"}
          />
          <g transform={`translate(${cx}, ${cy - 4})`} className={reduced ? undefined : "pfm-stamp-drop"}>
            <rect x="-26" y="-12" width="16" height="16" rx="2" fill="#b9721e" stroke="#ffebb8" strokeWidth="1.6" />
            <rect x="-6" y="-18" width="18" height="22" rx="2" fill="#d88f28" stroke="#ffebb8" strokeWidth="1.6" />
            <rect x="16" y="-10" width="14" height="14" rx="2" fill="#a86217" stroke="#ffebb8" strokeWidth="1.6" />
          </g>
        </g>
      ) : null}

      {burst.signature === "harbor_chain" || burst.signature === "patrol_cutter" ? (
        <g>
          <circle cx={cx} cy={cy} r="92" fill={`url(#${tealGlowId})`} />
          {/* Sea-glass teal beacon searchlight sweep */}
          <polygon
            points={`${cx - 140},${cy - 8} ${cx + 175},${cy - 68} ${cx + 175},${cy + 52}`}
            fill={`url(#${beamGradId})`}
            className={reduced ? undefined : "pfm-beam-sweep"}
          />
          {/* Taut iron boom chain across the channel */}
          <path
            d={`M ${cx - 170} ${cy + 14} Q ${cx} ${cy + 34}, ${cx + 170} ${cy + 14}`}
            fill="none"
            stroke="#8ef2e3"
            strokeWidth="3.2"
            strokeDasharray="11 6"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          <circle
            cx={cx}
            cy={cy + 8}
            r="34"
            fill="none"
            stroke="#2bb6a3"
            strokeWidth="2.4"
            className={reduced ? undefined : "pfm-ripple-expand"}
          />
        </g>
      ) : null}

      {burst.signature === "guild_smuggler" ||
      burst.signature === "guild_merchant" ||
      burst.signature === "guild_dockwarden" ? (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r="44"
            fill="none"
            stroke={palette.primary}
            strokeWidth="2.8"
            className={reduced ? undefined : "pfm-ripple-expand"}
          />
          <circle
            cx={cx}
            cy={cy}
            r="68"
            fill="none"
            stroke={palette.rim}
            strokeWidth="1.6"
            strokeDasharray="6 6"
            className={reduced ? undefined : "pfm-ripple-expand-2"}
          />
        </g>
      ) : null}

      {/* Companion Tide Ledger Ink Stamp on Left Engine Flank when an Action triggers Refund / Draw Suppressed */}
      {showLedgerTriggerOverlay ? (
        <g transform={`translate(112, ${burst.activeSeat === 2 ? 78 : 222})`}>
          <path
            d="M -42 12 C -14 -14, 18 18, 48 -8"
            fill="none"
            stroke="#f5e6c8"
            strokeWidth="2.2"
            strokeLinecap="round"
            className={reduced ? undefined : "pfm-stroke-draw"}
          />
          <g className={reduced ? undefined : "pfm-stamp-drop"}>
            <circle r="21" fill="#7f221d" stroke="#f7c873" strokeWidth="2.2" />
            <path d="M -9 2 Q -4 -5 0 2 T 9 2" fill="none" stroke="#ffdf9e" strokeWidth="2" strokeLinecap="round" />
            {burst.drawSuppressed ? (
              <line x1="-15" y1="-15" x2="15" y2="15" stroke="#ffd4c4" strokeWidth="2.4" strokeLinecap="round" />
            ) : null}
          </g>
        </g>
      ) : null}
    </svg>
  );
}

/**
 * Pure presentational signature effect & resource-flow burst overlay for Harbor Guild.
 * Mounts inside `.ptf-arena-board` with `pointer-events: none` inside the quiet central water basin.
 * Zero eve/API hooks, zero duplicated game state, zero stale triggers on replay scrub or pointer moves.
 */
export function PlayEffectBurst({
  triggerKey,
  cardId,
  archetype,
  cargoDelta,
  coinRefund,
  bonusDraw,
  drawSuppressed = false,
  reducedMotion,
  activeSeat = 1,
  comboBonus = 0,
  taxCoin = 0,
  deckDrawCount = 0,
  originX = 0.5,
  originY = 0.52,
  onComplete,
}: PlayEffectBurstProps) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const uid = useId().replace(/:/g, "");
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const latestPropsRef = useRef({
    cardId,
    archetype,
    cargoDelta,
    coinRefund,
    bonusDraw,
    drawSuppressed,
    activeSeat,
    comboBonus,
    taxCoin,
    deckDrawCount,
    originX,
    originY,
  });
  latestPropsRef.current = {
    cardId,
    archetype,
    cargoDelta,
    coinRefund,
    bonusDraw,
    drawSuppressed,
    activeSeat,
    comboBonus,
    taxCoin,
    deckDrawCount,
    originX,
    originY,
  };

  const [activeBurst, setActiveBurst] = useState<ActiveBurstState | null>(null);

  // Keyed strictly on triggerKey (+ isReduced) so parent pointer-move re-renders never re-trigger a burst.
  useEffect(() => {
    if (!triggerKey) {
      setActiveBurst(null);
      return undefined;
    }

    const p = latestPropsRef.current;
    const nextBurst: ActiveBurstState = {
      key: triggerKey,
      cardId: p.cardId,
      archetype: p.archetype,
      signature: resolveSignatureEffect(p.cardId, p.archetype),
      cargoDelta: p.cargoDelta,
      coinRefund: p.coinRefund,
      bonusDraw: p.bonusDraw,
      drawSuppressed: p.drawSuppressed,
      activeSeat: p.activeSeat,
      comboBonus: p.comboBonus,
      taxCoin: p.taxCoin,
      deckDrawCount: p.deckDrawCount,
      originX: p.originX,
      originY: p.originY,
    };

    setActiveBurst(nextBurst);

    const duration = isReduced ? REDUCED_DURATION_MS : FULL_DURATION_MS;
    const timer = window.setTimeout(() => {
      setActiveBurst((curr) => (curr?.key === triggerKey ? null : curr));
      onCompleteRef.current?.();
    }, duration);

    return () => window.clearTimeout(timer);
  }, [triggerKey, isReduced]);

  if (!activeBurst) {
    return null;
  }

  const totalSlipDraws = activeBurst.drawSuppressed
    ? 0
    : Math.min(2, Math.max(activeBurst.bonusDraw, activeBurst.deckDrawCount));

  const refundTokens = Math.min(3, Math.max(0, activeBurst.coinRefund));
  const signatureLabel = getSignatureLabel(
    activeBurst.signature,
    activeBurst.cargoDelta,
    activeBurst.comboBonus,
    activeBurst.drawSuppressed,
  );

  return (
    <div
      key={activeBurst.key}
      className="pfm-burst-layer"
      data-testid="play-effect-burst"
      data-card-id={activeBurst.cardId}
      data-signature={activeBurst.signature}
      data-reduced-motion={isReduced ? "true" : undefined}
      aria-hidden="true"
    >
      <div className="pfm-burst-basin">
        <div className="pfm-burst-envelope">
          <SignatureArtworkSvg burst={activeBurst} reduced={isReduced} uid={uid} />

          {/* Readable Resource & Signature Callout Chips */}
          <div className="pfm-callout-cluster">
            <span className="pfm-callout-chip pfm-callout-signature">{signatureLabel}</span>

            {activeBurst.cargoDelta > 0 ? (
              <span className="pfm-callout-chip pfm-callout-cargo" data-delay="1">
                +{activeBurst.cargoDelta} CARGO
              </span>
            ) : null}

            {activeBurst.coinRefund > 0 ? (
              <span className="pfm-callout-chip pfm-callout-refund" data-delay="2">
                REFUND +{activeBurst.coinRefund} COIN
              </span>
            ) : null}

            {activeBurst.bonusDraw > 0 && !activeBurst.drawSuppressed ? (
              <span className="pfm-callout-chip pfm-callout-draw" data-delay="3">
                +{activeBurst.bonusDraw} BONUS DRAW
              </span>
            ) : activeBurst.drawSuppressed ? (
              <span className="pfm-callout-chip pfm-callout-suppressed" data-delay="3">
                +0 DRAW · PATCHED
              </span>
            ) : null}

            {activeBurst.taxCoin > 0 ? (
              <span className="pfm-callout-chip pfm-callout-tax" data-delay="2">
                RIVAL -{activeBurst.taxCoin} COIN
              </span>
            ) : null}
          </div>

          {/* Animated Coin Refund Tokens (+1 per coin so visual count matches exact arithmetic) */}
          {!isReduced && refundTokens > 0
            ? Array.from({ length: refundTokens }, (_, i) => (
                <div
                  key={`coin-${i}`}
                  className="pfm-coin-token"
                  data-seat={activeBurst.activeSeat}
                  style={{ animationDelay: `${110 + i * 95}ms` }}
                >
                  +1
                </div>
              ))
            : null}

          {/* Animated Deck -> Hand Card-Back Slips */}
          {!isReduced && totalSlipDraws > 0
            ? Array.from({ length: totalSlipDraws }, (_, i) => (
                <div
                  key={`slip-${i}`}
                  className="pfm-draw-slip"
                  data-seat={activeBurst.activeSeat}
                  style={{ animationDelay: `${130 + i * 110}ms` }}
                >
                  <div className="pfm-draw-slip-inner">+1</div>
                </div>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}
