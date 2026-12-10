"use client";

import React from "react";
import type { CardArtEntry, CardDefinition, EditableNumericField } from "./contracts";
import { ARCHETYPE_META, FIELD_LABELS, fmtSigned, type PlayedCardStep } from "./ui-helpers";
import { ArchetypeGlyph, CargoIcon, CoinIcon, DrawIcon } from "./icons";

interface HarborCardProps {
  readonly card: CardDefinition;
  readonly art?: CardArtEntry;
  readonly variant?: "arena" | "codex";
  readonly selected?: boolean;
  readonly onSelect?: () => void;
  readonly step?: PlayedCardStep;
  readonly patchedFields?: ReadonlyMap<EditableNumericField, { from: number; to: number }>;
  readonly stepBadge?: string;
}

function CardArtworkFrame({
  card,
  art,
  variant,
}: {
  readonly card: CardDefinition;
  readonly art?: CardArtEntry;
  readonly variant: "arena" | "codex";
}) {
  if (art) {
    return (
      <div className={`ptf-card-art ptf-card-art--illustrated ptf-card-art--${variant}`}>
        <picture>
          <source srcSet={art.webp} type="image/webp" />
          <img
            src={art.jpg}
            alt={art.alt}
            width={640}
            height={480}
            loading={variant === "arena" ? "eager" : "lazy"}
            decoding="async"
            className="ptf-card-art-img"
          />
        </picture>
        <span className="ptf-card-type-chip">
          {card.type === "engine" ? "ENGINE" : (card.tags[0] ?? "action").toUpperCase()}
        </span>
      </div>
    );
  }

  const isEngine = card.type === "engine";
  const palette =
    card.archetype === "smuggler"
      ? { skyTop: "#27171f", skyBot: "#5c2724", sea: "#1a2430", accent: "#f6a55c", glint: "#ffd89b" }
      : card.archetype === "merchant"
        ? { skyTop: "#242c3c", skyBot: "#6b5023", sea: "#16313d", accent: "#f3c75f", glint: "#fff0b8" }
        : { skyTop: "#132631", skyBot: "#1f4e57", sea: "#0e222b", accent: "#7fd7da", glint: "#d3f8f8" };

  return (
    <div className={`ptf-card-art ptf-card-art--${variant}`} aria-hidden="true">
      <svg viewBox="0 0 180 72" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={`sky-${card.id}-${variant}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.skyTop} />
            <stop offset="100%" stopColor={palette.skyBot} />
          </linearGradient>
        </defs>
        <rect width="180" height="72" fill={`url(#sky-${card.id}-${variant})`} />
        <rect y="46" width="180" height="26" fill={palette.sea} />
        <path
          d="M0 49 Q30 45 60 49 T120 49 T180 49"
          stroke={palette.glint}
          strokeOpacity="0.28"
          strokeWidth="1"
          fill="none"
        />
        <circle cx="144" cy="19" r="9" fill={palette.glint} fillOpacity="0.22" />
        <circle cx="144" cy="19" r="5" fill={palette.glint} fillOpacity="0.88" />

        {isEngine ? (
          <g>
            <path d="M18 47 H68 V51 H18 Z" fill="#3a2c20" />
            <rect
              x="26"
              y="22"
              width="24"
              height="25"
              rx="2"
              fill="#2d3b46"
              stroke={palette.accent}
              strokeWidth="1.2"
            />
            <path d="M23 23 L38 13 L53 23 Z" fill={palette.accent} />
            <rect x="34" y="30" width="8" height="10" rx="1" fill={palette.glint} />
            <path d="M50 26 L112 16 L112 36 Z" fill={palette.glint} fillOpacity="0.18" />
          </g>
        ) : card.archetype === "smuggler" ? (
          <g>
            <path d="M36 49 L116 49 L105 57 L46 57 Z" fill="#261918" stroke={palette.accent} strokeWidth="1" />
            <path d="M64 49 L78 24 L92 49 Z" fill="#442525" stroke={palette.glint} strokeOpacity="0.55" strokeWidth="1" />
            <circle cx="114" cy="47" r="3" fill={palette.glint} />
          </g>
        ) : card.archetype === "merchant" ? (
          <g>
            <path d="M28 48 L124 48 L114 58 L38 58 Z" fill="#3d2b16" stroke={palette.accent} strokeWidth="1" />
            <path d="M52 48 V20 L78 34 L52 41 Z" fill="#f3e1b4" fillOpacity="0.88" />
            <path d="M84 48 V23 L108 36 L84 42 Z" fill={palette.accent} fillOpacity="0.85" />
          </g>
        ) : (
          <g>
            <path
              d="M0 44 Q45 50 90 44 T180 44"
              stroke={palette.accent}
              strokeWidth="1.8"
              strokeDasharray="5 3"
              fill="none"
            />
            <path d="M44 49 L122 49 L112 57 L52 57 Z" fill="#17323c" stroke={palette.glint} strokeWidth="1.1" />
            <path d="M74 49 V22 L98 35 L74 42 Z" fill={palette.glint} fillOpacity="0.82" />
          </g>
        )}
      </svg>
      <span className="ptf-card-type-chip">
        {card.type === "engine" ? "ENGINE" : (card.tags[0] ?? "action").toUpperCase()}
      </span>
    </div>
  );
}

export function HarborCard({
  card,
  art,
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
  if (card.triggersPerTurn !== undefined && card.triggersPerTurn > 0) {
    statPills.push({
      key: "triggersPerTurn",
      label: "Limit",
      value: card.triggersPerTurn,
      patch: patchedFields?.get("triggersPerTurn"),
    });
  }
  if (card.comboBonus !== undefined && card.comboBonus > 0) {
    statPills.push({
      key: "comboBonus",
      label: "Combo",
      value: card.comboBonus,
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
  if (card.coinGain !== undefined && card.coinGain > 0) {
    statPills.push({
      key: "coinGain",
      label: "Coin",
      value: card.coinGain,
      patch: patchedFields?.get("coinGain"),
    });
  }
  if (card.taxCoin !== undefined && card.taxCoin > 0) {
    statPills.push({
      key: "taxCoin",
      label: "Tax",
      value: card.taxCoin,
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
        <span className="ptf-mono" style={{ opacity: 0.92 }}>
          {stepBadge ?? `${card.copies}×`}
        </span>
      </div>

      <CardArtworkFrame card={card} art={art} variant={variant} />

      <div className="ptf-card-head">
        <div style={{ minWidth: 0 }}>
          <div className="ptf-card-name">{card.name}</div>
          {variant === "codex" && card.flavorText ? (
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
          {statPills.slice(0, 4).map((pill) => (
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
              <CargoIcon size={12} /> {fmtSigned(step.cargoDelta)}
            </span>
          ) : null}
          {step.coinDelta !== 0 ? (
            <span style={{ color: "#8c5709", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <CoinIcon size={12} /> {fmtSigned(step.coinDelta)}
            </span>
          ) : null}
          {step.drawDelta > 0 ? (
            <span style={{ color: "#175c62", display: "inline-flex", alignItems: "center", gap: 3 }}>
              <DrawIcon size={12} /> +{step.drawDelta}
            </span>
          ) : null}
          {step.totalRefundCoin > 0 ? (
            <span className="ptf-card-trigger-chip">Engine +{step.totalRefundCoin}c</span>
          ) : null}
        </div>
      ) : null}
    </Container>
  );
}
