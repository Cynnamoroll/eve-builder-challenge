export async function flyCard(
  layer: HTMLElement, face: HTMLElement, from: DOMRect, to: DOMRect, kind: "draw" | "play", reduced: boolean,
): Promise<void> {
  if (reduced || document.hidden || !layer.isConnected || !face.isConnected || typeof layer.animate !== "function") return;
  const lr = layer.getBoundingClientRect(), fr = face.getBoundingClientRect();
  const w = face.offsetWidth || fr.width, h = face.offsetHeight || fr.height;
  if (!(lr.width > 0 && lr.height > 0 && w > 0 && h > 0 && from.width > 0 && from.height > 0 && to.width > 0 && to.height > 0)) return;
  const clone = face.cloneNode(true) as HTMLElement;
  clone.inert = true;
  clone.dataset.flight = kind;
  clone.removeAttribute("id");
  clone.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
  clone.setAttribute("aria-hidden", "true");
  Object.assign(clone.style, {
    position: "absolute", left: "0", top: "0", right: "auto", bottom: "auto",
    margin: "0", minWidth:"0", width: `${w}px`, height: `${h}px`, boxSizing: "border-box",
    transformOrigin: "50% 50%", pointerEvents: "none", transition: "none",
    animation: "none", opacity: "1", visibility: "visible", willChange: "transform",
  });
  const ox = lr.left + layer.clientLeft, oy = lr.top + layer.clientTop;
  const x0 = from.left - ox + (from.width - w) / 2, y0 = from.top - oy + (from.height - h) / 2;
  const x1 = to.left - ox + (to.width - w) / 2, y1 = to.top - oy + (to.height - h) / 2;
  const sx0 = from.width / w, sy0 = from.height / h, sx1 = to.width / w, sy1 = to.height / h;
  const lift = Math.min(120, Math.max(24, Math.hypot(x1 - x0, y1 - y0) * (kind === "draw" ? 0.22 : 0.28)));
  const tilt = Math.max(-10, Math.min(10, (x1 - x0) * 0.02));
  const frames: Keyframe[] = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8, arc = 4 * t * (1 - t);
    const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t - lift * arc;
    const sx = sx0 + (sx1 - sx0) * t, sy = sy0 + (sy1 - sy0) * t;
    return { transform: `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) rotate(${(tilt * arc).toFixed(2)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})` };
  });
  const duration = kind === "draw" ? 360 : 420;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let anim: Animation | undefined;
  layer.appendChild(clone);
  try {
    anim = clone.animate(frames, { duration, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" });
    await Promise.race([
      anim.finished.catch(() => undefined),
      new Promise<void>((r) => { timer = setTimeout(r, Math.min(900, duration + 350)); }),
    ]);
  } catch {
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    anim?.cancel();
    clone.remove();
  }
}
