"use client";
import { useCallback, useEffect, useMemo, useRef, type DragEvent as ReactDragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

export interface UseHarborDragOptions {
  layerRef: RefObject<HTMLElement | null>;
  fieldRef: RefObject<HTMLElement | null>;
  disabled?: boolean;
  onPlay: (index: number, from: DOMRect) => void;
}
export interface HarborDragBindProps {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => void;
  onClickCapture: (e: ReactMouseEvent<HTMLElement>) => void;
  onDragStart: (e: ReactDragEvent<HTMLElement>) => void;
}
type DragSession = {
  pointerId: number; pointerType: string; index: number; legal: boolean;
  button: HTMLElement; face: HTMLElement; field: HTMLElement | null;
  startX: number; startY: number; grabX: number; grabY: number; origRect: DOMRect;
  active: boolean; captured: boolean; overField: boolean; clone: HTMLElement | null;
  prevVis: string; baseOffX: number; baseOffY: number; tx: number; ty: number;
  lastMove: Event | null; detach: () => void;
};

const MOUSE_PX = 6, TOUCH_UP_PX = 10, TOUCH_SCROLL_PX = 6, SETTLE_MS = 180, SUPPRESS_MS = 60;
const hitRect = (el: HTMLElement | null, x: number, y: number): boolean => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
};
const releaseCapture = (d: DragSession) => {
  if (!d.captured) return;
  d.captured = false;
  try { if (d.button.hasPointerCapture?.(d.pointerId)) d.button.releasePointerCapture(d.pointerId); } catch {}
};
const makeFaceClone = (face: HTMLElement, fallback: DOMRect): HTMLElement => {
  const live = face.getBoundingClientRect();
  const rect = live.width > 0 && live.height > 0 ? live : fallback;
  const clone = face.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id"); clone.setAttribute("aria-hidden", "true");
  const cs = window.getComputedStyle(face);
  Object.assign(clone.style, {
    position: "absolute", left: "0px", top: "0px", margin: "0px", boxSizing: "border-box",
    pointerEvents: "none", transition: "none", willChange: "transform", transformOrigin: "top left",
    transform: "none", visibility: "visible", ...(cs.fontSize ? { fontSize: cs.fontSize } : {}),
    ...(rect.width > 0 && rect.height > 0 ? { width: `${rect.width}px`, height: `${rect.height}px`, minWidth: "0px", minHeight: "0px", maxWidth: "none", maxHeight: "none" } : {}),
  });
  return clone;
};

export function useHarborDrag(options: UseHarborDragOptions) {
  const latestRef = useRef(options); latestRef.current = options;
  const dragRef = useRef<DragSession | null>(null);
  const settleRef = useRef<(() => void) | null>(null);
  const suppressRef = useRef<{ active: boolean; timer: number | null }>({ active: false, timer: null });
  const setSuppress = useCallback((on: boolean) => {
    suppressRef.current.active = on;
    if (suppressRef.current.timer !== null) { window.clearTimeout(suppressRef.current.timer); suppressRef.current.timer = null; }
    if (on) suppressRef.current.timer = window.setTimeout(() => { suppressRef.current.active = false; suppressRef.current.timer = null; }, SUPPRESS_MS);
  }, []);
  const cancelSettle = useCallback(() => { settleRef.current?.(); settleRef.current = null; }, []);
  const abortDrag = useCallback((suppressClick = false) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null; d.detach(); releaseCapture(d);
    if (!d.active) return;
    if (suppressClick) setSuppress(true);
    d.clone?.remove(); d.face.style.visibility = d.prevVis;
    d.field?.classList.remove("hg-drag-active"); d.field?.removeAttribute("data-drop-ready");
  }, [setSuppress]);
  useEffect(() => { if (options.disabled) { abortDrag(false); cancelSettle(); } }, [options.disabled, abortDrag, cancelSettle]);
  useEffect(() => () => { abortDrag(false); cancelSettle(); setSuppress(false); }, [abortDrag, cancelSettle, setSuppress]);

  const handlers = useMemo(() => {
    const updateDrag = (d: DragSession, x: number, y: number) => {
      const layer = latestRef.current.layerRef.current;
      if (!d.clone || !layer) return;
      const lr = layer.getBoundingClientRect();
      d.tx = x - d.grabX - (lr.left + d.baseOffX); d.ty = y - d.grabY - (lr.top + d.baseOffY);
      d.clone.style.transform = `translate3d(${d.tx}px, ${d.ty}px, 0)`;
      if (!d.legal || !d.field) return;
      const over = hitRect(d.field, x, y);
      if (over !== d.overField) { d.overField = over; if (over) d.field.setAttribute("data-drop-ready", "true"); else d.field.removeAttribute("data-drop-ready"); }
    };
    const settleBack = (d: DragSession) => {
      const { clone, face, prevVis, baseOffX, baseOffY, tx, ty } = d;
      let anim: Animation | null = null;
      const finish = () => { clone?.remove(); face.style.visibility = prevVis; if (settleRef.current === cancel) settleRef.current = null; };
      const cancel = () => { if (anim) { anim.onfinish = null; anim.oncancel = null; try { anim.cancel(); } catch {} anim = null; } finish(); };
      const layer = latestRef.current.layerRef.current;
      const reduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (!clone || !layer || reduced || typeof clone.animate !== "function") { finish(); return; }
      const tr = face.getBoundingClientRect(), lr = layer.getBoundingClientRect();
      const ex = tr.left - (lr.left + baseOffX), ey = tr.top - (lr.top + baseOffY);
      if (Math.hypot(ex - tx, ey - ty) < 1) { finish(); return; }
      settleRef.current = cancel;
      anim = clone.animate([{ transform: `translate3d(${tx}px, ${ty}px, 0)` }, { transform: `translate3d(${ex}px, ${ey}px, 0)` }], { duration: SETTLE_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" });
      anim.onfinish = finish; anim.oncancel = finish;
    };
    const onMove = (e: PointerEvent | ReactPointerEvent<HTMLElement>) => {
      const d = dragRef.current, native = "nativeEvent" in e ? e.nativeEvent : e;
      if (!d || d.pointerId !== e.pointerId || d.lastMove === native) return;
      d.lastMove = native;
      if (!d.active) {
        const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
        if (d.pointerType === "touch") {
          if ((Math.abs(dx) >= TOUCH_SCROLL_PX && Math.abs(dx) >= Math.abs(dy)) || dy >= 8) { abortDrag(false); return; }
          if (-dy < TOUCH_UP_PX || -dy <= Math.abs(dx) * 1.15) return;
        } else if (Math.hypot(dx, dy) < MOUSE_PX) return;
        const layer = latestRef.current.layerRef.current;
        if (!layer || latestRef.current.disabled) { abortDrag(false); return; }
        const clone = makeFaceClone(d.face, d.origRect);
        layer.appendChild(clone);
        const base = clone.getBoundingClientRect(), lr = layer.getBoundingClientRect();
        d.baseOffX = base.left - lr.left; d.baseOffY = base.top - lr.top; d.clone = clone;
        d.prevVis = d.face.style.visibility; d.face.style.visibility = "hidden"; d.active = true;
        d.field = latestRef.current.fieldRef.current;
        if (d.legal) d.field?.classList.add("hg-drag-active");
        if (typeof d.button.setPointerCapture === "function") { try { d.button.setPointerCapture(d.pointerId); d.captured = true; } catch { d.captured = false; } }
      }
      if (e.cancelable) e.preventDefault();
      updateDrag(d, e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent | ReactPointerEvent<HTMLElement>) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      dragRef.current = null; d.detach(); releaseCapture(d);
      if (!d.active) return;
      setSuppress(true); updateDrag(d, e.clientX, e.clientY);
      const valid = d.legal && !latestRef.current.disabled && hitRect(d.field, e.clientX, e.clientY) && !!d.clone;
      d.field?.classList.remove("hg-drag-active"); d.field?.removeAttribute("data-drop-ready");
      if (valid && d.clone) { const from = d.clone.getBoundingClientRect(); d.clone.remove(); d.face.style.visibility = d.prevVis; latestRef.current.onPlay(d.index, from); }
      else settleBack(d);
    };
    const onCancel = (e: PointerEvent | ReactPointerEvent<HTMLElement>) => { if (dragRef.current?.pointerId === e.pointerId) abortDrag(dragRef.current.active); };
    const start = (e: ReactPointerEvent<HTMLElement>, index: number, legal: boolean) => {
      if (latestRef.current.disabled || dragRef.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      cancelSettle(); setSuppress(false);
      const button = e.currentTarget, face = button.querySelector<HTMLElement>(".ptf-card") ?? button, origRect = face.getBoundingClientRect();
      const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); abortDrag(true); } };
      const onBlur = () => abortDrag(true);
      const onTouch = (ev: TouchEvent) => { const cur = dragRef.current, t = ev.touches.length === 1 ? ev.touches[0] : null; if (cur && ev.cancelable && (cur.active || (t && -(t.clientY - cur.startY) >= 4 && -(t.clientY - cur.startY) > Math.abs(t.clientX - cur.startX) * 1.15))) ev.preventDefault(); };
      window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onCancel); window.addEventListener("keydown", onKey); window.addEventListener("blur", onBlur);
      if (e.pointerType === "touch") window.addEventListener("touchmove", onTouch, { passive: false });
      const detach = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onCancel); window.removeEventListener("keydown", onKey); window.removeEventListener("blur", onBlur); if (e.pointerType === "touch") window.removeEventListener("touchmove", onTouch); };
      dragRef.current = { pointerId: e.pointerId, pointerType: e.pointerType, index, legal, button, face, field: null, startX: e.clientX, startY: e.clientY, grabX: e.clientX - origRect.left, grabY: e.clientY - origRect.top, origRect, active: false, captured: false, overField: false, clone: null, prevVis: "", baseOffX: 0, baseOffY: 0, tx: 0, ty: 0, lastMove: null, detach };
    };
    return { start, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onCancel, onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => { const d = dragRef.current; if (d?.active && d.pointerId === e.pointerId) abortDrag(true); }, onClickCapture: (e: ReactMouseEvent<HTMLElement>) => { if (!suppressRef.current.active) return; setSuppress(false); e.preventDefault(); e.stopPropagation(); }, onDragStart: (e: ReactDragEvent<HTMLElement>) => e.preventDefault() };
  }, [abortDrag, cancelSettle, setSuppress]);
  const bind = useCallback((index: number, legal: boolean): HarborDragBindProps => ({ onPointerDown: (e) => handlers.start(e, index, legal), onPointerMove: handlers.onPointerMove, onPointerUp: handlers.onPointerUp, onPointerCancel: handlers.onPointerCancel, onLostPointerCapture: handlers.onLostPointerCapture, onClickCapture: handlers.onClickCapture, onDragStart: handlers.onDragStart }), [handlers]);
  return { bind };
}
