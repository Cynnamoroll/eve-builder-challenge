"use client";

import React, { useState } from "react";
import type { CardDefinition, EditableNumericField } from "@/shared/contracts";
import { ARCHETYPE_META, FIELD_LABELS, fmtSigned, type PlayedCardStep } from "./ui-helpers";
import { ArchetypeGlyph, CargoIcon, CoinIcon, DrawIcon } from "./icons";

export interface HarborCardProps {
  readonly card: CardDefinition;
  readonly variant?: "arena" | "codex" | "print";
  readonly selected?: boolean;
  readonly onSelect?: () => void;
  readonly step?: PlayedCardStep;
  readonly patchedFields?: ReadonlyMap<EditableNumericField, { from: number; to: number }>;
  readonly stepBadge?: string;
}

/** Card IDs that have original 4:3 illustrations in /public/art/cards/ */
export const ILLUSTRATED_CARD_IDS = new Set<string>([
  "tide_ledger",
  "bribe_dockmaster",
  "night_skiff",
  "customs_house",
  "spice_barge",
  "harbor_chain",
  "patrol_cutter",
  "false_manifest",
  "fog_signal",
  "hidden_cove",
  "ledger_clerk",
  "charter_broker",
  "gilded_crane",
  "harbor_convoy",
  "toll_bell",
  "signal_lantern",
  "iron_pier",
  "flagship_warrant",
]);

function CardArtworkVignette({
  card,
  variant,
}: {
  readonly card: CardDefinition;
  readonly variant: "arena" | "codex" | "print";
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const hasPaintedArt = ILLUSTRATED_CARD_IDS.has(card.id) && !imgFailed;
  const isEngine = card.type === "engine";

  const palette =
    card.archetype === "smuggler"
      ? { skyTop: "#27171f", skyBot: "#5c2724", sea: "#13222e", accent: "#e8913a", glint: "#ffd89b" }
      : card.archetype === "merchant"
        ? { skyTop: "#242c3c", skyBot: "#6b5023", sea: "#142e3b", accent: "#f0c258", glint: "#fff0b8" }
        : { skyTop: "#122430", skyBot: "#1c4a52", sea: "#0e1f29", accent: "#2bb6a3", glint: "#c8f6ef" };

  return (
    <div className="ptf-card-art">
      {hasPaintedArt ? (
        <picture>
          <source type="image/webp" srcSet={`/art/cards/${card.id}.webp`} />
          <img
            src={`/art/cards/${card.id}.jpg`}
            alt={card.name}
            width={640}
            height={480}
            loading={variant === "arena" ? "eager" : "lazy"}
            decoding="async"
            onError={() => setImgFailed(true)}
            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
          />
        </picture>
      ) : (
        <svg viewBox="0 0 180 68" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <linearGradient id={`sky-${card.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.skyTop} />
              <stop offset="100%" stopColor={palette.skyBot} />
            </linearGradient>
          </defs>
          <rect width="180" height="68" fill={`url(#sky-${card.id})`} />
          <rect y="42" width="180" height="26" fill={palette.sea} />
          <path d="M0 44 Q30 40 60 44 T120 44 T180 44" stroke={palette.glint} strokeOpacity="0.28" strokeWidth="1" fill="none" />
          <path d="M0 54 Q45 50 90 54 T180 54" stroke={palette.glint} strokeOpacity="0.18" strokeWidth="1" fill="none" />
          <circle cx="144" cy="18" r="9" fill={palette.glint} fillOpacity="0.2" />
          <circle cx="144" cy="18" r="4.8" fill={palette.glint} fillOpacity="0.88" />
          {isEngine ? (
            <g>
              <path d="M18 43 H72 V48 H18 Z" fill="#3a2c20" />
              <rect x="28" y="18" width="26" height="25" rx="2" fill="#2d3b46" stroke={palette.accent} strokeWidth="1.2" />
              <path d="M24 19 L41 9 L58 19 Z" fill={palette.accent} />
              <rect x="37" y="26" width="8" height="10" rx="1" fill={palette.glint} />
              <path d="M54 22 L116 11 L116 33 Z" fill={palette.glint} fillOpacity="0.18" />
            </g>
          ) : card.archetype === "smuggler" ? (
            <g>
              <path d="M36 45 L118 45 L107 54 L46 54 Z" fill="#261918" stroke={palette.accent} strokeWidth="1" />
              <path d="M64 45 L78 18 L92 45 Z" fill="#442525" stroke={palette.glint} strokeOpacity="0.55" strokeWidth="1" />
              <circle cx="116" cy="43" r="3" fill={palette.glint} />
              <rect x="52" y="38" width="11" height="7" rx="1" fill={palette.accent} />
            </g>
          ) : card.archetype === "merchant" ? (
            <g>
              <path d="M28 45 L124 45 L114 55 L38 55 Z" fill="#3d2b16" stroke={palette.accent} strokeWidth="1" />
              <path d="M52 45 V16 L78 29 L52 36 Z" fill="#f3e1b4" fillOpacity="0.88" />
              <path d="M84 45 V19 L108 31 L84 37 Z" fill={palette.accent} fillOpacity="0.85" />
              <rect x="40" y="38" width="9" height="7" rx="1" fill={palette.accent} />
            </g>
          ) : (
            <g>
              <path d="M0 39 Q45 45 90 39 T180 39" stroke={palette.accent} strokeWidth="1.8" strokeDasharray="5 3" fill="none" />
              <path d="M44 46 L122 46 L112 54 L52 54 Z" fill="#17323c" stroke={palette.glint} strokeWidth="1.1" />
              <path d="M74 46 V17 L98 30 L74 37 Z" fill={palette.glint} fillOpacity="0.82" />
            </g>
          )}
        </svg>
      )}
      <span className="ptf-card-type-chip">
        {card.type === "engine" ? "ENGINE" : (card.tags[0] ?? "action").toUpperCase()}
      </span>
    </div>
  );
}

/**
 * Pure presentational Harbor Guild tabletop playing card.
 * Flat, high-contrast parchment text/cost/effect layout paired with original gouache card art.
 */
export function HarborCard({
  card,
  variant = "arena",
  selected = false,
  onSelect,
  step,
  patchedFields,
  stepBadge,
}: HarborCardProps) {
  const guild = ARCHETYPE_META[card.archetype];
  const hasPatch = patchedFields !== undefined && patchedFields.size > 0;
  const costPatch = patchedFields?.get("cost");
  const cargoPatch = patchedFields?.get("cargo");

  const Container = onSelect ? "button" : "article";

  const statPills: Array<{
    key: EditableNumericField;
    label: string;
    value: number;
    patch?: { from: number; to: number };
  }> = [];

  if ((card.coinRefund !== undefined && card.coinRefund > 0) || patchedFields?.has("coinRefund")) {
    statPills.push({
      key: "coinRefund",
      label: "Refund",
      value: card.coinRefund ?? 0,
      patch: patchedFields?.get("coinRefund"),
    });
  }
  if ((card.triggersPerTurn !== undefined && card.triggersPerTurn > 0) || patchedFields?.has("triggersPerTurn")) {
    statPills.push({
      key: "triggersPerTurn",
      label: "Limit",
      value: card.triggersPerTurn ?? 0,
      patch: patchedFields?.get("triggersPerTurn"),
    });
  }
  if ((card.comboBonus !== undefined && card.comboBonus > 0) || patchedFields?.has("comboBonus")) {
    statPills.push({
      key: "comboBonus",
      label: "Combo",
      value: card.comboBonus ?? 0,
      patch: patchedFields?.get("comboBonus"),
    });
  }
  if ((card.draw !== undefined && card.draw > 0) || patchedFields?.has("draw")) {
    statPills.push({
      key: "draw",
      label: "Draw",
      value: card.draw ?? 0,
      patch: patchedFields?.get("draw"),
    });
  }
  if ((card.coinGain !== undefined && card.coinGain > 0) || patchedFields?.has("coinGain")) {
    statPills.push({
      key: "coinGain",
      label: "Coin",
      value: card.coinGain ?? 0,
      patch: patchedFields?.get("coinGain"),
    });
  }
  if ((card.taxCoin !== undefined && card.taxCoin > 0) || patchedFields?.has("taxCoin")) {
    statPills.push({
      key: "taxCoin",
      label: "Tax",
      value: card.taxCoin ?? 0,
      patch: patchedFields?.get("taxCoin"),
    });
  }

  return (
    <Container
      type={onSelect ? "button" : undefined}
      onClick={onSelect}
      className={`ptf-card ptf-card--${variant} ${onSelect ? "ptf-card-interactive" : ""}`}
      data-archetype={card.archetype}
      data-selected={selected ? "true" : undefined}
      data-patched={hasPatch ? "true" : undefined}
      aria-pressed={onSelect ? selected : undefined}
    >
      <div className="ptf-card-ribbon">
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <ArchetypeGlyph archetype={card.archetype} size={11} />
          {guild.shortLabel}
        </span>
        <span className="ptf-mono" style={{ opacity: 0.94 }}>
          {stepBadge ?? `${card.copies}×`}
        </span>
      </div>

      <CardArtworkVignette card={card} variant={variant} />

      <div className="ptf-card-head">
        <div style={{ minWidth: 0 }}>
          <div className="ptf-card-name">{card.name}</div>
          {variant !== "arena" && card.flavorText ? (
            <div className="ptf-card-flavor">{card.flavorText}</div>
          ) : null}
        </div>
        <div className="ptf-card-medallions">
          <span
            className="ptf-card-cost"
            data-patched={costPatch ? "true" : undefined}
            title={`Cost: ${card.cost} Coin`}
          >
            {card.cost}
          </span>
          {card.cargo > 0 || cargoPatch ? (
            <span
              className="ptf-card-cargo-pip"
              data-patched={cargoPatch ? "true" : undefined}
              title={`Cargo: +${card.cargo}`}
            >
              +{card.cargo}
            </span>
          ) : null}
        </div>
      </div>

      {hasPatch && patchedFields ? (
        <div className="ptf-card-patch-callout">
          {Array.from(patchedFields.entries()).map(([field, diff]) => (
            <span key={field} className="ptf-mono">
              PATCH {FIELD_LABELS[field]}: {diff.from} → {diff.to}
            </span>
          ))}
        </div>
      ) : null}

      <div className="ptf-card-rules">{card.rulesText}</div>

      {statPills.length > 0 ? (
        <div className="ptf-card-stats">
          {statPills.slice(0, 3).map((pill) => (
            <span
              key={pill.key}
              className="ptf-card-stat-pill"
              data-patched={pill.patch ? "true" : undefined}
            >
              {pill.label}{" "}
              {pill.patch ? (
                <span>
                  {pill.patch.from}→{pill.patch.to}
                </span>
              ) : pill.key === "triggersPerTurn" ? (
                `${pill.value}×`
              ) : (
                `+${pill.value}`
              )}
            </span>
          ))}
        </div>
      ) : null}

      {step ? (
        <div className="ptf-card-delta-bar">
          {step.cargoDelta !== 0 ? (
            <span style={{ color: "#156343", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <CargoIcon size={12} /> {fmtSigned(step.cargoDelta)} Cargo
            </span>
          ) : null}
          {step.totalRefundCoin > 0 ? (
            <span className="ptf-chip-refund" title="Engine coin refund">
              <CoinIcon size={11} /> Refund +{step.totalRefundCoin}
            </span>
          ) : step.coinDelta !== 0 ? (
            <span style={{ color: "#8c5709", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <CoinIcon size={12} /> {fmtSigned(step.coinDelta)}
            </span>
          ) : null}
          {step.totalTriggerDraw > 0 ? (
            <span className="ptf-chip-draw" title="Engine bonus hand draw">
              <DrawIcon size={11} /> +{step.totalTriggerDraw} Card
            </span>
          ) : step.triggeredEffects.some((e) => e.kind === "engine_trigger" && e.sourceCardId === "tide_ledger") ? (
            <span className="ptf-chip-nodraw" title="Patched engine: refund kept, bonus hand draw removed">
              <DrawIcon size={11} /> +0 Draw
            </span>
          ) : step.drawDelta > 0 ? (
            <span className="ptf-chip-draw" title="Card draw">
              <DrawIcon size={11} /> +{step.drawDelta} Card
            </span>
          ) : null}
        </div>
      ) : null}
    </Container>
  );
}
