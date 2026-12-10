"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { openInteractions } from "eve/events";
import { useEveAgent, type EveMessage } from "eve/react";
import type {
  BalancePatch,
  GameCatalog,
  LabRuntimeStatus,
  LabStateResponse,
  PairedValidationReport,
  PatchPolicyEvaluation,
  PatchRevisionRecord,
  PendingApprovalCardData,
  RecordedReplayBundle,
  SimulationSummary,
} from "@/shared/contracts";

export interface UseBalanceLabReturn {
  status: LabRuntimeStatus | null;
  catalog: GameCatalog | null;
  loading: boolean;
  error: string | null;
  signIn: (accessCode: string) => Promise<boolean>;
  signOut: () => Promise<void>;

  mode: "live" | "recorded_replay";
  replayBundle: RecordedReplayBundle | null;
  enterRecordedReplay: () => Promise<void>;
  exitRecordedReplay: () => void;

  agent: {
    status: string;
    messages: readonly EveMessage[];
    error: Error | null;
    send: (text: string) => Promise<void>;
    cancel: () => Promise<void>;
    newSession: () => void;
    pendingApprovals: PendingApprovalCardData[];
    approveInteraction: (interactionId: string, optionId?: string) => Promise<void>;
    denyInteraction: (interactionId: string, optionId?: string) => Promise<void>;
  };

  exploration: SimulationSummary | null;
  revisions: PatchRevisionRecord[];
  activeValidation: PairedValidationReport | null;
  busyAction: string | null;
  runExploration: (opts?: { startSeed?: number; pairCount?: number }) => Promise<SimulationSummary | null>;
  checkPatchPolicy: (patch: BalancePatch) => Promise<PatchPolicyEvaluation>;
  runPairedValidation: (opts: {
    patch: BalancePatch;
    splitKind?: "validation" | "retune_validation";
    startSeed?: number;
    pairCount?: number;
    allowReuseSplit?: boolean;
  }) => Promise<PairedValidationReport | null>;
  refreshState: () => Promise<void>;
}

export function useBalanceLab(): UseBalanceLabReturn {
  const eveAgent = useEveAgent();

  const [status, setStatus] = useState<LabRuntimeStatus | null>(null);
  const [catalog, setCatalog] = useState<GameCatalog | null>(null);
  const [exploration, setExploration] = useState<SimulationSummary | null>(null);
  const [revisions, setRevisions] = useState<PatchRevisionRecord[]>([]);
  const [activeValidation, setActiveValidation] = useState<PairedValidationReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<"live" | "recorded_replay">("live");
  const [replayBundle, setReplayBundle] = useState<RecordedReplayBundle | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const res = await fetch("/api/lab/state", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Failed to load lab state (HTTP ${res.status})`);
      }
      const data = (await res.json()) as LabStateResponse;
      setStatus(data.status);
      setCatalog(data.catalog);
      if (data.latestExploration) {
        setExploration(data.latestExploration);
      }
      setRevisions(data.revisions);
      const latestValidated = data.revisions.find((r) => r.validationReport)?.validationReport ?? null;
      if (latestValidated) {
        setActiveValidation((prev) => prev ?? latestValidated);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const signIn = useCallback(
    async (accessCode: string) => {
      setError(null);
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessCode }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error || "Sign in failed.");
        return false;
      }
      await refreshState();
      return true;
    },
    [refreshState],
  );

  const signOut = useCallback(async () => {
    await fetch("/api/auth", { method: "DELETE" });
    await refreshState();
  }, [refreshState]);

  const enterRecordedReplay = useCallback(async () => {
    setBusyAction("Loading recorded replay bundle...");
    setError(null);
    try {
      const res = await fetch("/api/lab/replay", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Recorded replay unavailable (HTTP ${res.status})`);
      }
      const bundle = (await res.json()) as RecordedReplayBundle;
      setReplayBundle(bundle);
      setMode("recorded_replay");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  }, []);

  const exitRecordedReplay = useCallback(() => {
    setMode("live");
  }, []);

  const runExploration = useCallback(
    async (opts?: { startSeed?: number; pairCount?: number }) => {
      setBusyAction("Running seeded exploration simulation...");
      setError(null);
      try {
        const res = await fetch("/api/lab/simulate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(opts ?? {}),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Simulation failed (HTTP ${res.status})`);
        }
        const summary = (await res.json()) as SimulationSummary;
        setExploration(summary);
        setMode("live");
        return summary;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [],
  );

  const checkPatchPolicy = useCallback(
    async (patch: BalancePatch): Promise<PatchPolicyEvaluation> => {
      const res = await fetch("/api/lab/patch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ patch }),
      });
      const data = (await res.json()) as PatchPolicyEvaluation;
      await refreshState();
      return data;
    },
    [refreshState],
  );

  const runPairedValidation = useCallback(
    async (opts: {
      patch: BalancePatch;
      splitKind?: "validation" | "retune_validation";
      startSeed?: number;
      pairCount?: number;
      allowReuseSplit?: boolean;
    }) => {
      setBusyAction("Running paired baseline vs. patched validation...");
      setError(null);
      try {
        const res = await fetch("/api/lab/validate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(opts),
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || `Validation failed (HTTP ${res.status})`);
        }
        const report = body as PairedValidationReport;
        setActiveValidation(report);
        setMode("live");
        await refreshState();
        return report;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusyAction(null);
      }
    },
    [refreshState],
  );

  const pendingApprovals = useMemo<PendingApprovalCardData[]>(() => {
    const open = openInteractions(eveAgent.view).filter(
      (item) => item.request.kind !== "sign-in" && item.answer === undefined,
    );
    return open.map((item) => {
      const options = (item.request.options ?? []).map((opt) => ({
        id: opt.id,
        label: opt.label,
        style: "style" in opt ? String(opt.style) : undefined,
      }));
      return {
        interactionId: item.interactionId,
        toolName: item.request.kind === "approval" ? "Single-call approval" : "Designer decision",
        prompt: item.request.prompt,
        patch: null,
        diffPreview: [],
        options:
          options.length > 0
            ? options
            : [
                { id: "approve", label: "Approve Patch", style: "primary" },
                { id: "deny", label: "Deny Patch" },
              ],
      };
    });
  }, [eveAgent.view]);

  const approveInteraction = useCallback(
    async (interactionId: string, optionId?: string) => {
      const target = pendingApprovals.find((p) => p.interactionId === interactionId);
      const chosen =
        optionId ||
        target?.options.find((o) => o.id.toLowerCase().includes("approve"))?.id ||
        target?.options[0]?.id ||
        "approve";
      await eveAgent.respond([{ interactionId, optionId: chosen }]);
      await refreshState();
    },
    [eveAgent, pendingApprovals, refreshState],
  );

  const denyInteraction = useCallback(
    async (interactionId: string, optionId?: string) => {
      const target = pendingApprovals.find((p) => p.interactionId === interactionId);
      const chosen =
        optionId ||
        target?.options.find(
          (o) =>
            o.id.toLowerCase().includes("deny") ||
            o.id.toLowerCase().includes("reject") ||
            o.id.toLowerCase().includes("cancel"),
        )?.id ||
        target?.options[1]?.id ||
        "deny";
      await eveAgent.respond([{ interactionId, optionId: chosen }]);
      await refreshState();
    },
    [eveAgent, pendingApprovals, refreshState],
  );

  const sendAgentMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      await eveAgent.send(trimmed);
      await refreshState();
    },
    [eveAgent, refreshState],
  );

  const effectiveCatalog = mode === "recorded_replay" && replayBundle ? replayBundle.catalog : catalog;
  const effectiveExploration =
    mode === "recorded_replay" && replayBundle ? replayBundle.exploration : exploration;
  const effectiveValidation =
    mode === "recorded_replay" && replayBundle ? replayBundle.approvedValidation : activeValidation;

  return {
    status,
    catalog: effectiveCatalog,
    loading,
    error,
    signIn,
    signOut,

    mode,
    replayBundle,
    enterRecordedReplay,
    exitRecordedReplay,

    agent: {
      status: eveAgent.status,
      messages: eveAgent.messages,
      error: eveAgent.error ?? null,
      send: sendAgentMessage,
      cancel: async () => {
        await eveAgent.cancel();
      },
      newSession: () => {
        eveAgent.newSession();
      },
      pendingApprovals,
      approveInteraction,
      denyInteraction,
    },

    exploration: effectiveExploration,
    revisions,
    activeValidation: effectiveValidation,
    busyAction,
    runExploration,
    checkPatchPolicy,
    runPairedValidation,
    refreshState,
  };
}
