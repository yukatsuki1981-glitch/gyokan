"use client";

// Full-screen viewer for a diary page's photos: pinch / double-tap / wheel to
// zoom, drag to move while zoomed, swipe left / right to change photo, swipe
// down (not zoomed) or × / Esc to close. No library.
//
// Fingers are read from touch events (iPhone Safari handles these reliably;
// preventDefault on touchstart / touchmove keeps Safari from turning a
// vertical drag into page scrolling, which cancels pointer events). The mouse
// is read from pointer events. Both feed the same gestureDown / Move / End.
//
// Rendered into document.body (portal), so its touches never reach the diary
// pager's own swipe handling underneath.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { JournalPhoto } from "@/lib/gyokan/journal-entry";

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP_PX = 10;
const SWIPE_MIN_PX = 60;
const DISMISS_MIN_PX = 110;
const SNAP = "transform 220ms cubic-bezier(0.25, 0.46, 0.45, 0.94)";

type Point = { x: number; y: number };
type Gesture =
  | { kind: "none" }
  | { kind: "pending"; start: Point; startT: Point } // one finger, direction not known yet
  | { kind: "pan"; start: Point; startT: Point } // zoomed: move the photo
  | { kind: "swipe"; start: Point } // not zoomed: left / right to change photo
  | { kind: "dismiss"; start: Point } // not zoomed: down to close
  | { kind: "pinch"; startDist: number; startScale: number; startMid: Point; startT: Point };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function PhotoViewer({
  photos,
  initialIndex,
  onClose,
}: {
  photos: JournalPhoto[];
  initialIndex: number;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() => clamp(initialIndex, 0, photos.length - 1));
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Transform of the photo (kept outside React state: updated every frame).
  const scaleRef = useRef(1);
  const tRef = useRef<Point>({ x: 0, y: 0 });
  const pointersRef = useRef(new Map<number, Point>());
  const gestureRef = useRef<Gesture>({ kind: "none" });
  const lastTapRef = useRef<{ time: number; point: Point } | null>(null);
  const movedRef = useRef(false);
  const indexRef = useRef(index);
  const onCloseRef = useRef(onClose);
  useEffect(() => { indexRef.current = index; }, [index]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  const count = photos.length;
  const photo = photos[index];

  /** Size of the photo on screen at scale 1 (fitted, never enlarged past its own size). */
  const fittedSize = useCallback(() => {
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img || !img.naturalWidth) return { w: 0, h: 0, sw: 0, sh: 0 };
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const fit = Math.min(sw / img.naturalWidth, sh / img.naturalHeight);
    return { w: img.naturalWidth * fit, h: img.naturalHeight * fit, sw, sh };
  }, []);

  /** Keeps a zoomed photo from being moved off screen. */
  const clampT = useCallback(
    (t: Point, scale: number): Point => {
      const { w, h, sw, sh } = fittedSize();
      const maxX = Math.max(0, (w * scale - sw) / 2);
      const maxY = Math.max(0, (h * scale - sh) / 2);
      return { x: clamp(t.x, -maxX, maxX), y: clamp(t.y, -maxY, maxY) };
    },
    [fittedSize],
  );

  const apply = useCallback((opts?: { animate?: boolean; extra?: Point; fade?: number }) => {
    const img = imgRef.current;
    if (!img) return;
    const t = tRef.current;
    const extra = opts?.extra ?? { x: 0, y: 0 };
    img.style.transition = opts?.animate ? SNAP : "none";
    img.style.transform = `translate3d(${t.x + extra.x}px, ${t.y + extra.y}px, 0) scale(${scaleRef.current})`;
    if (rootRef.current) rootRef.current.style.backgroundColor = `rgba(0, 0, 0, ${0.94 * (opts?.fade ?? 1)})`;
  }, []);

  const resetZoom = useCallback(
    (animate: boolean) => {
      scaleRef.current = 1;
      tRef.current = { x: 0, y: 0 };
      apply({ animate });
    },
    [apply],
  );

  /** Zooms to `scale`, keeping the screen point `at` (relative to the stage's centre) still. */
  const zoomAt = useCallback(
    (scale: number, at: Point, animate: boolean) => {
      const next = clamp(scale, 1, MAX_SCALE);
      const prev = scaleRef.current;
      const t = tRef.current;
      // The photo point under `at` stays under `at`.
      const q = { x: (at.x - t.x) / prev, y: (at.y - t.y) / prev };
      scaleRef.current = next;
      tRef.current = next === 1 ? { x: 0, y: 0 } : clampT({ x: at.x - q.x * next, y: at.y - q.y * next }, next);
      apply({ animate });
    },
    [apply, clampT],
  );

  const go = useCallback(
    (delta: number) => {
      const next = indexRef.current + delta;
      if (next < 0 || next >= count) return false;
      setIndex(next);
      return true;
    },
    [count],
  );

  // A new photo starts unzoomed.
  useLayoutEffect(() => {
    resetZoom(false);
  }, [index, resetZoom]);

  // While open: the page behind doesn't scroll, the browser doesn't zoom the
  // page (iPhone pinch = gesture events), keys work, focus is inside.
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const body = document.body;
    const prevOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    const root = rootRef.current;
    const stopTouchScroll = (e: TouchEvent) => e.preventDefault();
    const stopGesture = (e: Event) => e.preventDefault();
    root?.addEventListener("touchmove", stopTouchScroll, { passive: false });
    document.addEventListener("gesturestart", stopGesture);
    document.addEventListener("gesturechange", stopGesture);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        go(1);
      }
    };
    // Capture: the diary editor's own Escape handler must not see it.
    document.addEventListener("keydown", onKey, true);
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      body.style.overflow = prevOverflow;
      root?.removeEventListener("touchmove", stopTouchScroll);
      document.removeEventListener("gesturestart", stopGesture);
      document.removeEventListener("gesturechange", stopGesture);
      document.removeEventListener("keydown", onKey, true);
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [go]);

  // Wheel / trackpad zoom (desktop). Native listener: React's is passive.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const at = { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 };
      zoomAt(scaleRef.current * Math.exp(-e.deltaY * 0.0025), at, false);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const stagePoint = (p: Point): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return p;
    return { x: p.x - rect.left - rect.width / 2, y: p.y - rect.top - rect.height / 2 };
  };

  const startPinch = () => {
    const [a, b] = [...pointersRef.current.values()];
    gestureRef.current = {
      kind: "pinch",
      startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      startScale: scaleRef.current,
      startMid: stagePoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      startT: { ...tRef.current },
    };
  };

  const gestureDown = (id: number, p: Point) => {
    pointersRef.current.set(id, p);
    if (pointersRef.current.size === 2) {
      movedRef.current = true;
      startPinch();
    } else if (pointersRef.current.size === 1) {
      movedRef.current = false;
      gestureRef.current = { kind: "pending", start: p, startT: { ...tRef.current } };
    }
  };

  const gestureMove = (id: number, e: Point) => {
    if (!pointersRef.current.has(id)) return;
    pointersRef.current.set(id, e);
    let g = gestureRef.current;

    if (g.kind === "pinch" && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = stagePoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const scale = clamp((g.startScale * dist) / g.startDist, 1, MAX_SCALE);
      const q = { x: (g.startMid.x - g.startT.x) / g.startScale, y: (g.startMid.y - g.startT.y) / g.startScale };
      scaleRef.current = scale;
      tRef.current = clampT({ x: mid.x - q.x * scale, y: mid.y - q.y * scale }, scale);
      apply();
      return;
    }

    if (g.kind === "pending") {
      const dx = e.x - g.start.x;
      const dy = e.y - g.start.y;
      if (Math.abs(dx) < TAP_SLOP_PX && Math.abs(dy) < TAP_SLOP_PX) return;
      movedRef.current = true;
      if (scaleRef.current > 1.01) g = { kind: "pan", start: g.start, startT: g.startT };
      else if (Math.abs(dx) > Math.abs(dy)) g = { kind: "swipe", start: g.start };
      else if (dy > 0) g = { kind: "dismiss", start: g.start };
      else g = { kind: "none" };
      gestureRef.current = g;
    }

    if (g.kind === "pan") {
      tRef.current = clampT(
        { x: g.startT.x + e.x - g.start.x, y: g.startT.y + e.y - g.start.y },
        scaleRef.current,
      );
      apply();
    } else if (g.kind === "swipe") {
      let dx = e.x - g.start.x;
      // Resist at the first / last photo.
      if ((dx > 0 && indexRef.current === 0) || (dx < 0 && indexRef.current === count - 1)) dx /= 3;
      apply({ extra: { x: dx, y: 0 } });
    } else if (g.kind === "dismiss") {
      const dy = Math.max(0, e.y - g.start.y);
      apply({ extra: { x: 0, y: dy }, fade: 1 - Math.min(dy / 400, 0.6) });
    }
  };

  const gestureEnd = (id: number, end: Point, cancelled: boolean) => {
    if (!pointersRef.current.has(id)) return;
    pointersRef.current.delete(id);
    const g = gestureRef.current;

    if (g.kind === "pinch") {
      if (pointersRef.current.size === 1) {
        // One finger left on the photo: carry on moving with it.
        const [p] = [...pointersRef.current.values()];
        gestureRef.current = { kind: "pan", start: p, startT: { ...tRef.current } };
      } else if (pointersRef.current.size === 0) {
        gestureRef.current = { kind: "none" };
        if (scaleRef.current < 1.05) resetZoom(true);
      }
      return;
    }
    if (pointersRef.current.size > 0) return;
    gestureRef.current = { kind: "none" };

    if (g.kind === "swipe") {
      const dx = end.x - g.start.x;
      const width = stageRef.current?.clientWidth ?? 0;
      const far = Math.abs(dx) > Math.max(SWIPE_MIN_PX, width * 0.18);
      if (!(far && go(dx < 0 ? 1 : -1))) apply({ animate: true });
      return;
    }
    if (g.kind === "dismiss") {
      const dy = end.y - g.start.y;
      if (dy > DISMISS_MIN_PX) onCloseRef.current();
      else apply({ animate: true });
      return;
    }
    if (g.kind === "pan") return;

    // A tap: two taps close together = zoom in / back.
    if (cancelled || movedRef.current) return;
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && now - last.time < DOUBLE_TAP_MS && Math.hypot(end.x - last.point.x, end.y - last.point.y) < 30) {
      lastTapRef.current = null;
      if (scaleRef.current > 1.01) resetZoom(true);
      else zoomAt(DOUBLE_TAP_SCALE, stagePoint(end), true);
    } else {
      lastTapRef.current = { time: now, point: end };
    }
  };

  // Native touch listeners (non-passive) call the latest gesture functions.
  const gestureRefs = useRef({ gestureDown, gestureMove, gestureEnd });
  useLayoutEffect(() => {
    gestureRefs.current = { gestureDown, gestureMove, gestureEnd };
  });

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const point = (t: Touch): Point => ({ x: t.clientX, y: t.clientY });
    const onStart = (e: TouchEvent) => {
      // Keeps Safari from scrolling / bouncing the page or zooming it on a
      // double tap; the gesture is ours from the first touch.
      if (e.cancelable) e.preventDefault();
      for (const t of Array.from(e.changedTouches)) gestureRefs.current.gestureDown(t.identifier, point(t));
    };
    const onMove = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      for (const t of Array.from(e.changedTouches)) gestureRefs.current.gestureMove(t.identifier, point(t));
    };
    const onEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) gestureRefs.current.gestureEnd(t.identifier, point(t), false);
    };
    const onCancel = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) gestureRefs.current.gestureEnd(t.identifier, point(t), true);
    };
    stage.addEventListener("touchstart", onStart, { passive: false });
    stage.addEventListener("touchmove", onMove, { passive: false });
    stage.addEventListener("touchend", onEnd);
    stage.addEventListener("touchcancel", onCancel);
    return () => {
      stage.removeEventListener("touchstart", onStart);
      stage.removeEventListener("touchmove", onMove);
      stage.removeEventListener("touchend", onEnd);
      stage.removeEventListener("touchcancel", onCancel);
    };
  }, []);

  // Mouse only (fingers come through the touch listeners above). Mouse ids
  // are kept apart from touch identifiers.
  const MOUSE_ID = -1;
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    gestureDown(MOUSE_ID, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    gestureMove(MOUSE_ID, { x: e.clientX, y: e.clientY });
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    gestureEnd(MOUSE_ID, { x: e.clientX, y: e.clientY }, e.type === "pointercancel");
  };

  if (!photo || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={rootRef}
      className="journal-photo-viewer fixed inset-0 z-[200] flex flex-col"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.94)" }}
      role="dialog"
      aria-modal="true"
      aria-label="写真"
      // React events bubble through the portal to the diary page's handlers.
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="relative z-[1] flex shrink-0 items-center justify-between px-3"
        style={{
          paddingTop: "max(8px, env(safe-area-inset-top))",
          paddingLeft: "max(12px, env(safe-area-inset-left))",
          paddingRight: "max(12px, env(safe-area-inset-right))",
        }}
      >
        <span className="min-w-[3rem] text-[13px] tabular-nums text-white/80" aria-live="polite">
          {count > 1 ? `${index + 1} / ${count}` : ""}
        </span>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          className="flex h-11 w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/10"
          aria-label="閉じる"
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div
        ref={stageRef}
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{
          touchAction: "none",
          marginBottom: "env(safe-area-inset-bottom)",
          marginLeft: "env(safe-area-inset-left)",
          marginRight: "env(safe-area-inset-right)",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={photo.id}
          ref={imgRef}
          src={photo.dataUrl}
          alt={count > 1 ? `写真 ${index + 1} / ${count}` : "写真"}
          draggable={false}
          className="absolute inset-0 m-auto h-full w-full object-contain"
          style={{ transformOrigin: "center center", willChange: "transform", pointerEvents: "none" }}
          onLoad={() => resetZoom(false)}
        />
      </div>
    </div>,
    document.body,
  );
}
