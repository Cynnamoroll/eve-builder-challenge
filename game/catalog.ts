import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PATCH_POLICY_LIMITS,
  type ArchetypeId,
  type CardDefinition,
  type DeckDefinition,
  type GameCatalog,
} from "../shared/contracts.ts";

interface RawCatalogJson {
  gameId: "harbor-guild";
  title: "Harbor Guild";
  version: string;
  winCargo: number;
  turnCap: number;
  startingHandSize: number;
  p2StartingCoin: number;
  turnCoinGain: number;
  maxCoin: number;
  cards: CardDefinition[];
  decks: DeckDefinition[];
}

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const CARDS_JSON_PATH = join(THIS_DIR, "cards.json");

let cachedCatalog: GameCatalog | null = null;

export const ALL_ARCHETYPES: readonly ArchetypeId[] = ["smuggler", "merchant", "dockwarden"];

export const MATCHUP_PAIRS: readonly (readonly [ArchetypeId, ArchetypeId])[] = [
  ["smuggler", "merchant"],
  ["smuggler", "dockwarden"],
  ["merchant", "dockwarden"],
];

export function formatCardRulesText(card: CardDefinition): string {
  if (card.type === "engine") {
    const triggerTag =
      card.archetype === "smuggler"
        ? "Contraband"
        : card.archetype === "merchant"
          ? "Trade"
          : "Patrol";
    const cap = card.triggersPerTurn ?? 1;
    const capText = cap === 1 ? "once/turn" : `up to ${cap}x/turn`;
    const effects: string[] = [];
    if ((card.cargo ?? 0) > 0) effects.push(`gain +${card.cargo} Cargo`);
    if ((card.coinRefund ?? 0) > 0) effects.push(`gain +${card.coinRefund} Coin`);
    if ((card.draw ?? 0) > 0) effects.push(`draw ${card.draw} card${card.draw === 1 ? "" : "s"}`);
    if ((card.taxCoin ?? 0) > 0) effects.push(`rival loses ${card.taxCoin} Coin`);
    const body = effects.length > 0 ? effects.join(" and ") : "no effect";
    return `Engine (${capText}): When you play a ${triggerTag} card, ${body}.`;
  }

  const sentences: string[] = [];
  const gains: string[] = [];
  if (card.cargo > 0) gains.push(`+${card.cargo} Cargo`);
  if ((card.coinGain ?? 0) > 0) gains.push(`+${card.coinGain} Coin`);
  if (gains.length > 0) {
    sentences.push(`Gain ${gains.join(" and ")}.`);
  }
  if ((card.draw ?? 0) > 0) {
    sentences.push(`Draw ${card.draw} card${card.draw === 1 ? "" : "s"}.`);
  }
  if ((card.taxCoin ?? 0) > 0) {
    sentences.push(`Rival loses ${card.taxCoin} Coin.`);
  }
  if ((card.comboBonus ?? 0) > 0) {
    if (card.archetype === "smuggler") {
      sentences.push(`+${card.comboBonus} extra Cargo if you played a Contraband card earlier this turn.`);
    } else if (card.archetype === "merchant") {
      sentences.push(`+${card.comboBonus} extra Cargo if you have an Engine in play.`);
    } else {
      sentences.push(`+${card.comboBonus} extra Cargo if trailing in Cargo.`);
    }
  }
  return sentences.join(" ").trim();
}

export function loadBaseCatalog(): GameCatalog {
  if (cachedCatalog) return cachedCatalog;
  const raw = JSON.parse(readFileSync(CARDS_JSON_PATH, "utf8")) as RawCatalogJson;
  const cards = raw.cards.map((card) => ({
    ...card,
    rulesText: formatCardRulesText(card),
  }));
  cachedCatalog = {
    ...raw,
    cards,
    editableBounds: { ...PATCH_POLICY_LIMITS.fieldBounds },
  };
  return cachedCatalog;
}

export function buildCardMap(cards: readonly CardDefinition[]): Map<string, CardDefinition> {
  const map = new Map<string, CardDefinition>();
  for (const card of cards) {
    map.set(card.id, card);
  }
  return map;
}

export function getDeckMap(decks: readonly DeckDefinition[]): Record<ArchetypeId, DeckDefinition> {
  const map = {} as Record<ArchetypeId, DeckDefinition>;
  for (const deck of decks) {
    map[deck.id] = deck;
  }
  return map;
}
