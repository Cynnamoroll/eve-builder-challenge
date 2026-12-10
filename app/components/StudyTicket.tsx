"use client";

import { useState } from "react";

type StudyKind = "harbor" | "arena" | "trial" | "imported";

const STUDIES: Record<StudyKind, { label: string; note: string; studyKey?: "harbor-guild" | "arena-duel" | "trial-race" }> = {
  harbor: {
    studyKey: "harbor-guild",
    label: "Harbor Guild (simulated guild win rate)",
    note: "Measure the Smugglers against a 45–55% win-rate target in bot matches. Every guild and every matchup must also fall within that range.",
  },
  arena: {
    studyKey: "arena-duel",
    label: "Arena Duel (simulated 1v1 combat win rate)",
    note: "Non-card 1v1 combat study: measure Vanguard against a 45–55% win-rate target on initiative-swapped simulated duels.",
  },
  trial: {
    studyKey: "trial-race",
    label: "Trial Race (simulated race seconds)",
    note: "Different game, same workflow: target a mean finish time of 50–54 seconds.",
  },
  imported: {
    label: "Imported study (64-hex CLI key)",
    note: "Use the study key printed by the local importer. Without a simulator, eve can suggest an experiment but cannot validate it.",
  },
};

const HEX64 = /^[0-9a-f]{64}$/;

export function StudyTicket({ onDraft, disabled }: { onDraft: (prompt: string) => void; disabled: boolean }) {
  const [kind, setKind] = useState<StudyKind>("harbor");
  const [hexKey, setHexKey] = useState("");
  const key = hexKey.trim();
  const valid = kind !== "imported" || HEX64.test(key);

  const prepare = () => {
    if (disabled || !valid) return;
    const studyKey = STUDIES[kind].studyKey;
    onDraft(
      studyKey
        ? `Use inspect_study with the real ${studyKey} Dry Dock study key. Report counts, unit, target, and provenance without causal claims. Propose a numeric change only if warranted and ask before any trial.`
        : `Use inspect_study with the real imported study key ${key}. Report counts, unit, target, and provenance without causal claims. If warranted, recommend one bounded numeric experiment as a hypothesis only. Do not claim the change works.`
    );
  };

  return (
    <fieldset className="study-ticket" disabled={disabled}>
      <legend>Game study</legend>
      <label htmlFor="ptf-study-kind">Dry Dock study</label>
      <select id="ptf-study-kind" className="ptf-input" value={kind} onChange={(e) => setKind(e.target.value as StudyKind)}>
        {(Object.keys(STUDIES) as StudyKind[]).map((k) => (
          <option key={k} value={k}>{STUDIES[k].label}</option>
        ))}
      </select>
      <p>{STUDIES[kind].note}</p>
      {kind === "imported" && (
        <label htmlFor="ptf-study-key">
          Imported study key (64 lowercase hex via CLI)
          <input
            id="ptf-study-key"
            className="ptf-input"
            type="text"
            value={hexKey}
            onChange={(e) => setHexKey(e.target.value)}
            placeholder="64 lowercase hex characters"
            aria-invalid={key.length > 0 && !valid}
            spellCheck={false}
          />
        </label>
      )}
      <button type="button" className="ptf-btn" disabled={disabled || !valid} onClick={prepare}>
        Prepare study request
      </button>
      <small>Fills an editable message only; does not send or approve. Next, choose Ask eve.</small>
    </fieldset>
  );
}
