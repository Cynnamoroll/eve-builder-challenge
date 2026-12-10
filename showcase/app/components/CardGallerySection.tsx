"use client";

import React, { useMemo, useState } from "react";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import type { ArtManifest, BalancePatch, CardDefinition } from "./contracts";
import { applyPatchToCards } from "./ui-helpers";
import { HarborCard } from "./HarborCard";

interface CardGallerySectionProps {
  readonly baseCards: readonly CardDefinition[];
  readonly approvedPatch: BalancePatch;
  readonly artManifest: ArtManifest;
}

type FilterValue = "all" | "smuggler" | "merchant" | "dockwarden";

export function CardGallerySection({
  baseCards,
  approvedPatch,
  artManifest,
}: CardGallerySectionProps) {
  const [filter, setFilter] = useState<FilterValue>("all");
  const [rulesMode, setRulesMode] = useState<"patched" | "baseline">("patched");

  const { cards, patchedFieldMap } = useMemo(
    () => applyPatchToCards(baseCards, rulesMode === "patched" ? approvedPatch : null),
    [baseCards, approvedPatch, rulesMode],
  );

  const visibleCards = useMemo(() => {
    if (filter === "all") return cards;
    return cards.filter((c) => c.archetype === filter);
  }, [cards, filter]);

  return (
    <section id="card-gallery" className="ptf-section">
      <div className="ptf-section-header">
        <div className="ptf-section-title-row">
          <div>
            <h2 className="ptf-section-title">
              Deck index
            </h2>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <SegmentedControl
            className="ptf-seg"
            value={filter}
            onValueChange={(v) => {
              if (
                v === "all" ||
                v === "smuggler" ||
                v === "merchant" ||
                v === "dockwarden"
              ) {
                setFilter(v);
              }
            }}
            aria-label="Filter Harbor Guild cards"
          >
            <SegmentedControlIndicator className="ptf-seg-indicator" />
            <SegmentedControlItem className="ptf-seg-item" value="all">
              All (18)
            </SegmentedControlItem>
            <SegmentedControlItem className="ptf-seg-item" value="smuggler">
              Smuggler
            </SegmentedControlItem>
            <SegmentedControlItem className="ptf-seg-item" value="merchant">
              Merchant
            </SegmentedControlItem>
            <SegmentedControlItem className="ptf-seg-item" value="dockwarden">
              Dockwarden
            </SegmentedControlItem>
          </SegmentedControl>

          <SegmentedControl
            className="ptf-seg"
            value={rulesMode}
            onValueChange={(v) => {
              if (v === "patched" || v === "baseline") setRulesMode(v);
            }}
            aria-label="Card rules version"
          >
            <SegmentedControlIndicator className="ptf-seg-indicator" />
            <SegmentedControlItem className="ptf-seg-item" value="patched">
              Patched Rules
            </SegmentedControlItem>
            <SegmentedControlItem className="ptf-seg-item" value="baseline">
              Baseline Rules
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
      </div>

      <div className="ptf-section-body">
        <div className="ptf-codex-grid ptf-codex-grid--showcase">
          {visibleCards.map((card) => (
            <HarborCard
              key={card.id}
              card={card}
              art={artManifest.cards.items[card.id]}
              variant="codex"
              patchedFields={patchedFieldMap.get(card.id)}
            />
          ))}
        </div>

        <div className="ptf-provenance-strip">
          <span>
            <strong>Art Direction:</strong> {artManifest.artDirection} — {artManifest.provenance.origin}.
          </span>
          <span className="ptf-mono">
            7 painted plates · 11 ink illustrations
          </span>
        </div>
      </div>
    </section>
  );
}
