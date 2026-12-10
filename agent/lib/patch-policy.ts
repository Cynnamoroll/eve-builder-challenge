import {
  PATCH_POLICY_LIMITS,
  type BalancePatch,
  type CardDefinition,
  type EditableNumericField,
  type GameCatalog,
  type PatchPolicyEvaluation,
} from "../../shared/contracts";

const ALLOWED_FIELDS = new Set<string>(Object.keys(PATCH_POLICY_LIMITS.fieldBounds));

export function getCardNumericField(card: CardDefinition, field: EditableNumericField): number {
  const val = card[field];
  return typeof val === "number" ? val : 0;
}

export function evaluatePatchPolicy(
  patch: Partial<BalancePatch> | null | undefined,
  catalog: GameCatalog,
): PatchPolicyEvaluation {
  const violations: string[] = [];
  const diffPreview: PatchPolicyEvaluation["diffPreview"] = [];
  const touchedSet = new Set<string>();

  if (!patch || typeof patch !== "object") {
    return {
      allowed: false,
      decision: "denied",
      reason: "Patch payload is missing or malformed.",
      violations: ["Patch payload is missing or malformed."],
      touchedCardIds: [],
      diffPreview: [],
    };
  }

  const edits = Array.isArray(patch.edits) ? patch.edits : [];
  if (edits.length === 0) {
    violations.push("Patch must include at least one numeric card edit.");
  }

  if (edits.length > PATCH_POLICY_LIMITS.maxTotalEdits) {
    violations.push(
      `Patch proposes ${edits.length} field edits, exceeding the maximum of ${PATCH_POLICY_LIMITS.maxTotalEdits}.`,
    );
  }

  const cardById = new Map<string, CardDefinition>(catalog.cards.map((c) => [c.id, c]));
  const seenCardField = new Set<string>();

  for (const edit of edits) {
    if (!edit || typeof edit !== "object") {
      violations.push("Encountered malformed edit entry.");
      continue;
    }

    const card = cardById.get(edit.cardId);
    if (!card) {
      violations.push(`Unknown cardId "${String(edit.cardId)}". Only cards in Harbor Guild catalog may be edited.`);
      continue;
    }

    touchedSet.add(card.id);

    if (!ALLOWED_FIELDS.has(edit.field)) {
      violations.push(
        `Field "${String(edit.field)}" on "${card.name}" is not editable. Only bounded numeric stats may be changed; rules text and win conditions are locked.`,
      );
      continue;
    }

    const field = edit.field as EditableNumericField;
    const dedupKey = `${card.id}:${field}`;
    if (seenCardField.has(dedupKey)) {
      violations.push(`Duplicate edit for "${card.name}" field "${field}".`);
      continue;
    }
    seenCardField.add(dedupKey);

    if (typeof edit.to !== "number" || !Number.isFinite(edit.to) || !Number.isInteger(edit.to)) {
      violations.push(`Target value for "${card.name}.${field}" must be a finite integer.`);
      continue;
    }

    const bound = catalog.editableBounds?.[field] ?? PATCH_POLICY_LIMITS.fieldBounds[field];
    if (edit.to < bound.min || edit.to > bound.max) {
      violations.push(
        `"${card.name}.${field}" target ${edit.to} is out of bounds (allowed range: [${bound.min}..${bound.max}]).`,
      );
    }

    const actualFrom = getCardNumericField(card, field);
    if (typeof edit.from === "number" && edit.from !== actualFrom) {
      violations.push(
        `"${card.name}.${field}" baseline mismatch: patch says from=${edit.from}, but current catalog has ${actualFrom}.`,
      );
    }

    if (edit.to === actualFrom) {
      violations.push(`"${card.name}.${field}" target ${edit.to} equals current value ${actualFrom} (no-op edit).`);
    }

    diffPreview.push({
      cardId: card.id,
      cardName: card.name,
      archetype: card.archetype,
      field,
      from: actualFrom,
      to: edit.to,
    });
  }

  const touchedCardIds = Array.from(touchedSet);
  if (touchedCardIds.length > PATCH_POLICY_LIMITS.maxCardsEdited) {
    violations.push(
      `Patch modifies ${touchedCardIds.length} unique cards (${touchedCardIds.join(", ")}), exceeding the hard limit of ${PATCH_POLICY_LIMITS.maxCardsEdited} cards per patch.`,
    );
  }

  if (violations.length > 0) {
    return {
      allowed: false,
      decision: "denied",
      reason: `Policy denied patch: ${violations.join(" ")}`,
      violations,
      touchedCardIds,
      diffPreview,
    };
  }

  return {
    allowed: true,
    decision: "user-approval",
    violations: [],
    touchedCardIds,
    diffPreview,
  };
}

export function formatPatchDiffPrompt(
  patch: BalancePatch,
  evaluation: PatchPolicyEvaluation,
): string {
  const lines = [
    `Approve Harbor Guild balance patch: ${patch.title}`,
    "",
    ...evaluation.diffPreview.map(
      (d) => `- ${d.cardName} (${d.archetype}): ${d.field} ${d.from} -> ${d.to}`,
    ),
    "",
    `Rationale: ${patch.rationale}`,
  ];
  return lines.join("\n");
}
