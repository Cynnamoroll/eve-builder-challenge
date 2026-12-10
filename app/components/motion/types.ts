"use client";

import { useEffect, useState } from "react";

export type MotionArchetype = "smuggler" | "merchant" | "dockwarden";
export type MotionCardKind = "engine" | "action";
export type MotionCardZone = "hand" | "table" | "engine" | "codex";

export type SignatureEffectKind =
  | "tide_ledger"
  | "night_skiff"
  | "bribe_dockmaster"
  | "customs_house"
  | "spice_barge"
  | "harbor_chain"
  | "patrol_cutter"
  | "guild_smuggler"
  | "guild_merchant"
  | "guild_dockwarden";

export interface ArchetypeMotionPalette {
  readonly primary: string;
  readonly glow: string;
  readonly rim: string;
  readonly ink: string;
  readonly badgeBg: string;
  readonly badgeText: string;
}

/**
 * Palette synced with Harbor Guild original dusk-harbor art handoff:
 * Deep water #0F1823/#162436, Lantern amber #E8913A, Beacon teal #2BB6A3, Parchment #F5EFE6.
 */
export const ARCHETYPE_MOTION_PALETTE: Record<MotionArchetype, ArchetypeMotionPalette> = {
  smuggler: {
    primary: "#e8913a",
    glow: "rgba(232, 145, 58, 0.42)",
    rim: "#f6b468",
    ink: "#9b2f24",
    badgeBg: "rgba(38, 19, 17, 0.90)",
    badgeText: "#ffdfb4",
  },
  merchant: {
    primary: "#eab949",
    glow: "rgba(234, 185, 73, 0.42)",
    rim: "#fae08f",
    ink: "#8b5a0c",
    badgeBg: "rgba(36, 28, 14, 0.90)",
    badgeText: "#fff0bf",
  },
  dockwarden: {
    primary: "#2bb6a3",
    glow: "rgba(43, 182, 163, 0.42)",
    rim: "#86e5d7",
    ink: "#155a61",
    badgeBg: "rgba(13, 35, 42, 0.90)",
    badgeText: "#c5faf1",
  },
};

const SIGNATURE_CARD_MAP: Readonly<Record<string, SignatureEffectKind>> = {
  tide_ledger: "tide_ledger",
  night_skiff: "night_skiff",
  bribe_dockmaster: "bribe_dockmaster",
  customs_house: "customs_house",
  spice_barge: "spice_barge",
  harbor_chain: "harbor_chain",
  patrol_cutter: "patrol_cutter",
};

export function resolveSignatureEffect(
  cardId: string,
  archetype: MotionArchetype,
): SignatureEffectKind {
  const direct = SIGNATURE_CARD_MAP[cardId];
  if (direct) return direct;
  if (archetype === "smuggler") return "guild_smuggler";
  if (archetype === "merchant") return "guild_merchant";
  return "guild_dockwarden";
}

export function usePrefersReducedMotion(override?: boolean): boolean {
  const [systemReduced, setSystemReduced] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setSystemReduced(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    return undefined;
  }, []);

  if (typeof override === "boolean") {
    return override || systemReduced;
  }
  return systemReduced;
}
