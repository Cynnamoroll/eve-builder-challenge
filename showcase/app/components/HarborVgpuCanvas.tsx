"use client";

import React, { useEffect, useRef, useState } from "react";
import harborReplayShader from "./harbor-replay.wgsl";

export interface HarborVgpuState {
  readonly p1Cargo: number;
  readonly p2Cargo: number;
  readonly winCargo: number;
  readonly activeCoin: number;
  readonly maxCoin: number;
  readonly selectedStepNorm: number;
  readonly refundIntensity: number;
  readonly cargoBurst: number;
  readonly drawBurst: number;
  readonly engineActive: boolean;
  readonly guildShaderIndex: number;
  readonly isPatched: boolean;
  readonly pointerU: number;
  readonly pointerV: number;
}

export type VgpuRuntimeMode = "initializing" | "webgpu_active" | "fallback_no_webgpu";

interface HarborVgpuCanvasProps {
  readonly scene: HarborVgpuState;
  readonly onModeChange?: (mode: VgpuRuntimeMode, detail: string) => void;
}

/**
 * Pure client-side interactive vGPU WebGPU layer composited over the painted Dusk Harbor playmat.
 * Falls back transparently to a matched 2D SVG flow overlay when WebGPU is unavailable.
 */
export function HarborVgpuCanvas({ scene, onModeChange }: HarborVgpuCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<HarborVgpuState>(scene);
  sceneRef.current = scene;

  const [runtimeMode, setRuntimeMode] = useState<VgpuRuntimeMode>("initializing");
  const [reducedMotion, setReducedMotion] = useState(false);

  const renderStaticRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let disposeGpu: (() => void) | null = null;

    async function bootVgpu(targetCanvas: HTMLCanvasElement) {
      if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
        if (!disposed) {
          setRuntimeMode("fallback_no_webgpu");
          onModeChange?.("fallback_no_webgpu", "2D SVG flow overlay (WebGPU unavailable)");
        }
        return;
      }

      try {
        const vgpu = await import("vgpu");
        const gpu = await vgpu.init();
        if (disposed) {
          gpu.dispose();
          return;
        }

        const outSurface = vgpu.surface(gpu, targetCanvas, {
          autoResize: true,
          dpr: [1, 2],
          alphaMode: "premultiplied",
          clearColor: [0, 0, 0, 0],
          label: "harbor-showcase-surface",
        });

        const startMs = performance.now();

        const buildUniforms = (elapsedSec: number) => {
          const s = sceneRef.current;
          const [w, h] = outSurface.size;
          return {
            resolution_time: [
              Math.max(w, 1),
              Math.max(h, 1),
              elapsedSec,
              reducedMotion ? 1 : 0,
            ] as const,
            p1_p2_cargo_coin: [
              s.p1Cargo / Math.max(s.winCargo, 1),
              s.p2Cargo / Math.max(s.winCargo, 1),
              s.activeCoin / Math.max(s.maxCoin, 1),
              s.selectedStepNorm,
            ] as const,
            flow_metrics: [
              s.refundIntensity,
              s.cargoBurst,
              s.drawBurst,
              s.engineActive ? 1 : 0,
            ] as const,
            accent_pointer: [
              s.guildShaderIndex,
              s.isPatched ? 1 : 0,
              s.pointerU,
              s.pointerV,
            ] as const,
          };
        };

        const stageEffect = vgpu.effect(gpu, harborReplayShader, {
          label: "harbor-showcase-effect",
          set: { u: buildUniforms(0) },
        });

        await stageEffect.compile(outSurface);
        if (disposed) {
          gpu.dispose();
          return;
        }

        const drawOnce = () => {
          if (disposed || outSurface.disposed) return;
          const elapsed = reducedMotion ? 0 : (performance.now() - startMs) / 1000;
          stageEffect.set({ u: buildUniforms(elapsed) });
          vgpu.frame(gpu, (f) => {
            f.pass(outSurface, stageEffect);
          });
        };

        renderStaticRef.current = drawOnce;
        drawOnce();

        let loopHandle: { stop(): void } | null = null;
        if (!reducedMotion) {
          loopHandle = vgpu.frameLoop(
            gpu,
            (f) => {
              if (outSurface.disposed) return;
              const elapsed = (performance.now() - startMs) / 1000;
              stageEffect.set({ u: buildUniforms(elapsed) });
              f.pass(outSurface, stageEffect);
            },
            { fps: 30 },
          );
        }

        disposeGpu = () => {
          renderStaticRef.current = null;
          loopHandle?.stop();
          gpu.dispose();
        };

        setRuntimeMode("webgpu_active");
        onModeChange?.("webgpu_active", "vGPU WebGPU shader active");
      } catch (err) {
        if (!disposed) {
          const msg = err instanceof Error ? err.message : "WebGPU unavailable";
          setRuntimeMode("fallback_no_webgpu");
          onModeChange?.("fallback_no_webgpu", `2D SVG fallback (${msg})`);
        }
      }
    }

    void bootVgpu(canvas);

    return () => {
      disposed = true;
      disposeGpu?.();
    };
  }, [reducedMotion, onModeChange]);

  useEffect(() => {
    if (reducedMotion && runtimeMode === "webgpu_active") {
      renderStaticRef.current?.();
    }
  }, [scene, reducedMotion, runtimeMode]);

  const accentStroke =
    scene.guildShaderIndex === 0
      ? "#e8913a"
      : scene.guildShaderIndex === 1
        ? "#f2c45a"
        : "#2bb6a3";
  const focusPct = 26 + scene.selectedStepNorm * 48;

  return (
    <div className="ptf-vgpu-layer" data-vgpu-mode={runtimeMode} aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="ptf-vgpu-canvas"
        style={{ display: runtimeMode === "fallback_no_webgpu" ? "none" : "block" }}
      />

      {runtimeMode === "fallback_no_webgpu" ? (
        <svg
          className="ptf-vgpu-canvas"
          viewBox="0 0 960 454"
          preserveAspectRatio="none"
          role="presentation"
        >
          <defs>
            <linearGradient id="flowArcFallbackEng" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#f3c669" stopOpacity="0.88" />
              <stop offset="100%" stopColor={accentStroke} stopOpacity="0.92" />
            </linearGradient>
            <linearGradient id="flowArcFallbackCargo" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={accentStroke} stopOpacity="0.9" />
              <stop offset="100%" stopColor="#2bb6a3" stopOpacity="0.9" />
            </linearGradient>
          </defs>

          <g opacity="0.28">
            <circle
              cx={(focusPct / 100) * 960}
              cy="232"
              r="78"
              stroke="#f3c75f"
              strokeWidth="1.25"
              fill="none"
            />
            <circle
              cx={(focusPct / 100) * 960}
              cy="232"
              r="122"
              stroke="#f3c75f"
              strokeWidth="1"
              strokeDasharray="4 6"
              fill="none"
            />
          </g>

          <path
            d={`M 164 356 Q ${((focusPct + 16) / 200) * 960} 112, ${(focusPct / 100) * 960} 226`}
            stroke="url(#flowArcFallbackEng)"
            strokeWidth={scene.engineActive ? 3 : 1.6}
            strokeOpacity={scene.engineActive ? 0.72 : 0.34}
            fill="none"
          />
          <path
            d={`M ${(focusPct / 100) * 960} 226 Q ${((focusPct + 84) / 200) * 960} 116, 796 356`}
            stroke="url(#flowArcFallbackCargo)"
            strokeWidth={scene.cargoBurst > 0.2 ? 3 : 1.6}
            strokeOpacity={scene.cargoBurst > 0.2 ? 0.76 : 0.34}
            fill="none"
          />
        </svg>
      ) : null}
    </div>
  );
}
