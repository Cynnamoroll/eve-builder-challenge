"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ARCHETYPE_MOTION_PALETTE,
  type MotionArchetype,
  usePrefersReducedMotion,
} from "./types";
import "./motion.css";

export type ZoneFlightKind = "deck_to_hand" | "hand_to_table" | "hand_to_engine";

export interface ZoneFlightSpec {
  readonly id: string;
  readonly kind: ZoneFlightKind;
  readonly archetype: MotionArchetype;
  readonly label?: string;
}

export interface ZoneCardFlightProps {
  /** Declarative active card flight (e.g. triggered by a draw or local play action). Null/undefined clears cleanly. */
  readonly flight: ZoneFlightSpec | null;
  readonly reducedMotion?: boolean;
  readonly onComplete?: (flightId: string) => void;
}

const FLIGHT_DURATION_MS = 600;

/**
 * Optional declarative pointer-events-none cross-zone card flight overlay
 * for deck -> hand draws and hand -> table/engine plays inside `.ptf-arena-board`.
 */
export function ZoneCardFlight({ flight, reducedMotion, onComplete }: ZoneCardFlightProps) {
  const isReduced = usePrefersReducedMotion(reducedMotion);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const flightRef = useRef(flight);
  flightRef.current = flight;
  const flightId = flight?.id ?? "";

  const [active, setActive] = useState<ZoneFlightSpec | null>(null);

  useEffect(() => {
    const current = flightRef.current;
    if (!flightId || !current || isReduced) {
      setActive(null);
      return undefined;
    }
    setActive(current);
    const timer = window.setTimeout(() => {
      setActive((curr) => (curr?.id === flightId ? null : curr));
      onCompleteRef.current?.(flightId);
    }, FLIGHT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [flightId, isReduced]);

  if (!active || isReduced) {
    return null;
  }

  const palette = ARCHETYPE_MOTION_PALETTE[active.archetype];

  return (
    <div
      key={active.id}
      className="pfm-flight-layer"
      data-testid="zone-card-flight"
      data-flight-kind={active.kind}
      aria-hidden="true"
    >
      <div
        className="pfm-flight-card"
        data-kind={active.kind}
        style={{ "--pfm-flight-border": palette.primary } as React.CSSProperties}
      >
        <span className="pfm-flight-label">
          {active.label ?? (active.kind === "deck_to_hand" ? "DRAW" : "PLAY")}
        </span>
      </div>
    </div>
  );
}
