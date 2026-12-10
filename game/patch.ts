import { buildCardMap, formatCardRulesText, loadBaseCatalog } from "./catalog.ts";
import {
  PATCH_POLICY_LIMITS,
  type BalancePatch,
  type CardDefinition,
  type EditableNumericField,
  type GameCatalog,
  type PatchPolicyEvaluation,
} from "../shared/contracts.ts";

const ALLOWED_FIELDS = new Set<string>(Object.keys(PATCH_POLICY_LIMITS.fieldBounds));
const ENGINE_ONLY_FIELDS = new Set<EditableNumericField>(["coinRefund", "triggersPerTurn"]);

export function evaluatePatchPolicy(
  patch: BalancePatch,
  catalog: GameCatalog = loadBaseCatalog()
): PatchPolicyEvaluation {
  const cardMap = buildCardMap(catalog.cards);
  const violations: string[] = [];
  const touched = new Set<string>();
  const seenPairs = new Set<string>();
  const diffPreview: PatchPolicyEvaluation["diffPreview"] = [];

  if (!patch || !Array.isArray(patch.edits) || patch.edits.length === 0) {
    return {
      allowed: false,
      decision: "denied",
      reason: "Patch must contain at least one numeric field edit.",
      violations: ["Patch must contain at least one numeric field edit."],
      touchedCardIds: [],
      diffPreview: [],
    };
  }

  if (patch.edits.length > PATCH_POLICY_LIMITS.maxTotalEdits) {
    violations.push(
      `Patch has ${patch.edits.length} edits; policy allows at most ${PATCH_POLICY_LIMITS.maxTotalEdits} edits.`
    );
  }

  for (const edit of patch.edits) {
    const card = cardMap.get(edit.cardId);
    if (!card) {
      violations.push(`Unknown cardId "${edit.cardId}".`);
      continue;
    }

    if (!ALLOWED_FIELDS.has(edit.field)) {
      violations.push(`Field "${String(edit.field)}" is not an editable numeric balance field.`);
      continue;
    }

    const field = edit.field as EditableNumericField;
    const pairKey = `${card.id}:${field}`;
    if (seenPairs.has(pairKey)) {
      violations.push(`Duplicate edit on ${card.id}.${field}.`);
      continue;
    }
    seenPairs.add(pairKey);
    touched.add(card.id);

    if (!Number.isInteger(edit.to)) {
      violations.push(`${card.name}.${field} target must be an integer (got ${edit.to}).`);
      continue;
    }

    if (ENGINE_ONLY_FIELDS.has(field) && card.type !== "engine") {
      violations.push(`${card.name} is an action card; "${field}" is editable on engines only.`);
      continue;
    }

    const bounds = PATCH_POLICY_LIMITS.fieldBounds[field];
    if (edit.to < bounds.min || edit.to > bounds.max) {
      violations.push(
        `${card.name}.${field}=${edit.to} violates guardrail bounds [${bounds.min}..${bounds.max}].`
      );
      continue;
    }

    const currentVal = (card[field] as number | undefined) ?? 0;
    if (edit.from !== currentVal) {
      violations.push(
        `${card.name}.${field} expected current value ${currentVal}, but patch declared from=${edit.from}.`
      );
      continue;
    }

    if (edit.to === currentVal) {
      violations.push(`${card.name}.${field} is already ${currentVal} (no-op edit).`);
      continue;
    }

    diffPreview.push({
      cardId: card.id,
      cardName: card.name,
      archetype: card.archetype,
      field,
      from: currentVal,
      to: edit.to,
    });
  }

  if (touched.size > PATCH_POLICY_LIMITS.maxCardsEdited) {
    violations.push(
      `Patch touches ${touched.size} unique cards; policy allows at most ${PATCH_POLICY_LIMITS.maxCardsEdited}.`
    );
  }

  const allowed = violations.length === 0 && diffPreview.length > 0;
  return {
    allowed,
    decision: allowed ? "user-approval" : "denied",
    ...(allowed ? {} : { reason: violations.join(" ") }),
    violations,
    touchedCardIds: [...touched],
    diffPreview,
  };
}

export function applyBalancePatch(
  patch: BalancePatch,
  catalog: GameCatalog = loadBaseCatalog()
): { readonly cards: CardDefinition[]; readonly evaluation: PatchPolicyEvaluation } {
  const evaluation = evaluatePatchPolicy(patch, catalog);
  if (!evaluation.allowed) {
    throw new Error(`Patch rejected by policy: ${evaluation.reason}`);
  }

  const editsByCard = new Map<string, Map<EditableNumericField, number>>();
  for (const edit of patch.edits) {
    let fMap = editsByCard.get(edit.cardId);
    if (!fMap) {
      fMap = new Map<EditableNumericField, number>();
      editsByCard.set(edit.cardId, fMap);
    }
    fMap.set(edit.field, edit.to);
  }

  const patchedCards = catalog.cards.map((card) => {
    const fMap = editsByCard.get(card.id);
    if (!fMap) return card;
    const updated: CardDefinition = { ...card };
    for (const [field, val] of fMap.entries()) {
      (updated as unknown as Record<string, unknown>)[field] = val;
    }
    updated.rulesText = formatCardRulesText(updated);
    return updated;
  });

  return { cards: patchedCards, evaluation };
}
