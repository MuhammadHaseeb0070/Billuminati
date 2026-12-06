"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Minus, Plus, Scan, X } from "lucide-react";
import { cx } from "../ui";

const MIN = 1;
const MAX = 6;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Pan-and-zoom bill viewer so people can check numbers against the bill.
 * Drag to move, mouse wheel / trackpad / pinch to zoom at the pointer, double-click or double-tap
 * to zoom in/out, keyboard + - 0 and arrows, buttons for everything. Full-screen mode for detail.
 */
function Viewer({ src, scanning, className, height, onFullscreen, fullscreen }: { src: string; scanning?: boolean; className?: string; height: string; onFullscreen?: () => void; fullscreen?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const lastTap = useRef(0);

  /** Keep the zoomed image inside the frame: it can't be dragged out of view. */
  const bound = useCallback((n: { s: number; x: number; y: number }) => {
    const el = box.current;
    const img = el?.querySelector("img");
    const s = clamp(n.s, MIN, MAX);
    if (!el || !img) return { s, x: n.x, y: n.y };
    const maxX = Math.max(0, (img.clientWidth * s - el.clientWidth) / 2);
    const maxY = Math.max(0, (img.clientHeight * s - el.clientHeight) / 2);
    return { s, x: clamp(n.x, -maxX, maxX), y: clamp(n.y, -maxY, maxY) };
  }, []);

  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      setT((p) => {
        const el = box.current;
        const s = clamp(p.s * factor, MIN, MAX);
        if (!el) return { ...p, s };
        const r = el.getBoundingClientRect();
        const px = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2);
        const py = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
        const k = s / p.s;
        return bound({ s, x: px - (px - p.x) * k, y: py - (py - p.y) * k });
      });
    },
    [bound],
  );

  // Wheel zoom must be non-passive to stop the page scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (scanning) return;
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, scanning]);

  const reset = () => setT({ s: 1, x: 0, y: 0 });

  const onPointerDown = (e: React.PointerEvent) => {
    if (scanning) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), s: t.s };
      drag.current = null;
    } else {
      drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y };
      const now = Date.now();
      if (e.pointerType !== "mouse" && now - lastTap.current < 300) {
        t.s > 1.2 ? reset() : zoomAt(2.5, e.clientX, e.clientY);
      }
      lastTap.current = now;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const target = clamp((pinch.current.s * d) / pinch.current.d, MIN, MAX);
      zoomAt(target / t.s, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else if (drag.current) {
      const d = drag.current;
      setT((p) => bound({ ...p, x: d.tx + (e.clientX - d.x), y: d.ty + (e.clientY - d.y) }));
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = 60;
    if (e.key === "+" || e.key === "=") zoomAt(1.4);
    else if (e.key === "-") zoomAt(1 / 1.4);
    else if (e.key === "0") reset();
    else if (e.key === "ArrowLeft") setT((p) => bound({ ...p, x: p.x + step }));
    else if (e.key === "ArrowRight") setT((p) => bound({ ...p, x: p.x - step }));
    else if (e.key === "ArrowUp") setT((p) => bound({ ...p, y: p.y + step }));
    else if (e.key === "ArrowDown") setT((p) => bound({ ...p, y: p.y - step }));
    else return;
    e.preventDefault();
  };

  const btn = "w-10 h-10 grid place-items-center rounded-full hover:bg-surface-2 disabled:opacity-40";
  return (
    <div className={cx("relative rounded-[16px] border border-line bg-surface-2 overflow-hidden select-none", className)} style={{ height }}>
      <div
        ref={box}
        tabIndex={0}
        role="img"
        aria-label="Bill image. Drag to move, scroll or pinch to zoom, plus and minus keys to zoom, arrow keys to move."
        onKeyDown={onKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => (t.s > 1.2 ? reset() : zoomAt(2.5, e.clientX, e.clientY))}
        className={cx("absolute inset-0 overflow-hidden outline-none", !scanning && (t.s > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"))}
        style={{ touchAction: "none" }}
      >
        <div
          className="absolute inset-0 flex items-center justify-center origin-center will-change-transform"
          style={{ transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`, transition: drag.current || pinch.current ? "none" : "transform 120ms cubic-bezier(0.2,0.8,0.2,1)" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" draggable={false} className="block max-w-full max-h-full object-contain pointer-events-none" />
        </div>
      </div>
      {scanning && (
        <div className="absolute inset-0 pointer-events-none" aria-hidden>
          <div className="scanline" />
        </div>
      )}
      {!scanning && (
        <>
          <div className="absolute left-3 top-3 rounded-full bg-surface/95 border border-line px-3 h-8 flex items-center text-[12px] text-ink-2 pointer-events-none">
            {t.s > 1 ? "Drag to move · double-click to reset" : "Scroll, pinch or double-click to zoom"}
          </div>
          <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-full border border-line bg-surface p-1 shadow-[var(--shadow-float)]">
            <button onClick={() => zoomAt(1 / 1.5)} disabled={t.s <= MIN} aria-label="Zoom out" className={btn}>
              <Minus size={18} strokeWidth={1.5} aria-hidden />
            </button>
            <span className="num text-[12px] w-11 text-center text-ink-2" aria-live="polite">{Math.round(t.s * 100)}%</span>
            <button onClick={() => zoomAt(1.5)} disabled={t.s >= MAX} aria-label="Zoom in" className={btn}>
              <Plus size={18} strokeWidth={1.5} aria-hidden />
            </button>
            <button onClick={reset} aria-label="Fit to frame" className={btn}>
              <Scan size={18} strokeWidth={1.5} aria-hidden />
            </button>
            {onFullscreen && (
              <button onClick={onFullscreen} aria-label={fullscreen ? "Close full screen" : "Open full screen"} className={btn}>
                {fullscreen ? <X size={18} strokeWidth={1.5} aria-hidden /> : <Maximize2 size={18} strokeWidth={1.5} aria-hidden />}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function BillImage({ src, scanning, className, height = "520px" }: { src: string; scanning?: boolean; className?: string; height?: string; maxHeight?: string }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    document.addEventListener("keydown", k);
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", k);
      document.body.style.overflow = o;
    };
  }, [full]);
  return (
    <>
      <Viewer src={src} scanning={scanning} className={className} height={height} onFullscreen={() => setFull(true)} />
      {full &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label="Bill image, full screen" className="fixed inset-0 z-[80] bg-bg p-2 sm:p-4">
            <Viewer src={src} height="100%" onFullscreen={() => setFull(false)} fullscreen />
          </div>,
          document.body,
        )}
    </>
  );
}
