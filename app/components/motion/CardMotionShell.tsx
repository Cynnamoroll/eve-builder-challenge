"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type MotionArchetype,
  type MotionCardKind,
  type MotionCardZone,
  usePrefersReducedMotion,
} from "./types";
import "./motion.css";

export interface CardMotionShellProps {
  readonly cardId: string;
  readonly archetype: MotionArchetype;
  readonly cardKind: MotionCardKind;
  readonly selected?: boolean;
  readonly playable?: boolean;
  readonly justPlayed?: boolean;
  readonly reducedMotion?: boolean;
  readonly children: React.ReactNode;
  /** Optional zone context for tailored hand fan, deck draw, or codex inspection pacing */
  readonly zone?: MotionCardZone;
  /** Trigger deck -> hand arrival glide when a card enters hand */
  readonly justDrawn?: boolean;
  /** Stagger index (0..5) when drawing or dealing multiple cards */
  readonly drawIndex?: number;
  /** Optional replay/step key to cleanly re-trigger arrival motion without stale state */
  readonly enterKey?: string;
  /** Subtle tabletop hand arc offset (e.g. -2 to +2) */
  readonly fanOffset?: number;
  /** Enable fine-pointer 3D inspection tilt & sheen (disabled on touch and reduced motion) */
  readonly tiltInteractive?: boolean;
  /** Callback when hover or keyboard focus inspection starts/ends */
  readonly onInspectChange?: (inspecting: boolean) => void;
  readonly className?: string;
}

type MotionPhase = "idle" | "drawn" | "played-action" | "played-engine";

const MAX_TILT_DEG = 5.5;

/**
 * Pure presentational card motion wrapper for Harbor Guild cards.
 * Wraps any card component (e.g. HarborCard) without duplicating card layout or touching game state.
 */
export function CardMotionShell({
  cardId,
  archetype,
  cardKind,
  selected = false,
  playable = false,
  justPlayed = false,
  reducedMotion,
  children,
  zone,
  justDrawn = false,
  drawIndex = 0,
  enterKey,
  fanOffset = 0,
  tiltInteractive = true,
  onInspectChange,
  className,
}: CardMotionShellProps) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const onInspectRef = useRef(onInspectChange);
  onInspectRef.current = onInspectChange;

  const [inspecting, setInspecting] = useState(false);
  const [phase, setPhase] = useState<MotionPhase>("idle");
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 28,
  });

  const resolvedZone: MotionCardZone =
    zone ?? (justDrawn || playable ? "hand" : cardKind === "engine" && justPlayed ? "engine" : "table");

  // Single StrictMode-safe bounded entrance/play effect.
  // Automatically settles back to "idle" so hover/focus transforms never conflict.
  useEffect(() => {
    if (isReduced) {
      setPhase("idle");
      return undefined;
    }

    if (justPlayed) {
      const nextPhase: MotionPhase = cardKind === "engine" ? "played-engine" : "played-action";
      setPhase(nextPhase);
      const settleMs = nextPhase === "played-engine" ? 580 : 520;
      const timer = window.setTimeout(() => setPhase("idle"), settleMs);
      return () => window.clearTimeout(timer);
    }

    if (justDrawn) {
      setPhase("drawn");
      const staggerMs = Math.min(4, Math.max(0, drawIndex)) * 85;
      const timer = window.setTimeout(() => setPhase("idle"), 520 + staggerMs);
      return () => window.clearTimeout(timer);
    }

    setPhase("idle");
    return undefined;
  }, [justPlayed, justDrawn, enterKey, cardKind, drawIndex, isReduced]);

  const setInspectState = useCallback((next: boolean) => {
    setInspecting((prev) => {
      if (prev !== next) {
        onInspectRef.current?.(next);
      }
      return next;
    });
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isReduced || !tiltInteractive) return;
      // Only tilt on fine pointer (mouse / stylus); keep touch scrolling and taps steady.
      if (e.pointerType === "touch") return;
      const node = shellRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const normX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const normY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const ry = (normX - 0.5) * 2 * MAX_TILT_DEG;
      const rx = -(normY - 0.5) * 2 * MAX_TILT_DEG;
      setTilt({
        rx: Number(rx.toFixed(2)),
        ry: Number(ry.toFixed(2)),
        gx: Math.round(normX * 100),
        gy: Math.round(normY * 100),
      });
    },
    [isReduced, tiltInteractive],
  );

  const handlePointerEnter = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch") return;
      setInspectState(true);
    },
    [setInspectState],
  );

  const handlePointerLeave = useCallback(() => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 28 });
    setInspectState(false);
  }, [setInspectState]);

  const handleFocus = useCallback(() => {
    setInspectState(true);
  }, [setInspectState]);

  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setInspectState(false);
      }
    },
    [setInspectState],
  );

  const clampedFan = Math.max(-3, Math.min(3, fanOffset));
  const clampedDelay = Math.min(4, Math.max(0, drawIndex)) * 85;

  const shellStyle = useMemo(
    () =>
      ({
        "--pfm-tilt-x": isReduced ? "0deg" : `${tilt.rx}deg`,
        "--pfm-tilt-y": isReduced ? "0deg" : `${tilt.ry}deg`,
        "--pfm-glint-x": `${tilt.gx}%`,
        "--pfm-glint-y": `${tilt.gy}%`,
        "--pfm-fan-rotate": isReduced || resolvedZone !== "hand" ? "0deg" : `${clampedFan * 2.1}deg`,
        "--pfm-fan-y": isReduced || resolvedZone !== "hand" ? "0px" : `${Math.abs(clampedFan) * 4}px`,
        "--pfm-draw-delay": `${clampedDelay}ms`,
      }) as React.CSSProperties,
    [isReduced, tilt.rx, tilt.ry, tilt.gx, tilt.gy, resolvedZone, clampedFan, clampedDelay],
  );

  const arrivalLabel =
    phase === "played-engine"
      ? "MOORED"
      : phase === "played-action"
        ? "PLAYED"
        : phase === "drawn"
          ? "DRAWN"
          : null;

  return (
    <div
      ref={shellRef}
      className={className ? `pfm-card-shell ${className}` : "pfm-card-shell"}
      style={shellStyle}
      data-card-id={cardId}
      data-archetype={archetype}
      data-card-kind={cardKind}
      data-zone={resolvedZone}
      data-selected={selected ? "true" : undefined}
      data-playable={playable ? "true" : undefined}
      data-inspecting={inspecting ? "true" : undefined}
      data-motion-phase={phase}
      data-reduced-motion={isReduced ? "true" : undefined}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <div className="pfm-card-entrance">
        <div className="pfm-card-tilt">
          {children}
          <span className="pfm-card-ring" aria-hidden="true" />
          <span className="pfm-card-sheen" aria-hidden="true" />
          {arrivalLabel ? (
            <span className="pfm-card-play-badge" aria-hidden="true">
              {arrivalLabel}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
