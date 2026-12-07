import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { clamp } from "../../core/math";
import type { NodeData, View } from "../../graph/types";
import { IDENTITY_VIEW, MAX_ZOOM, MIN_ZOOM, fitView, zoomAt, type Size } from "../lib/viewport";

export interface Viewport {
  view: View;
  viewRef: React.RefObject<View>;
  setView: (view: View) => void;
  /** Fit nodes into the container (uses latest nodes when omitted). */
  fit: (nodes?: readonly NodeData[]) => void;
  zoomBy: (factor: number) => void;
  size: () => Size;
  /** Container size in screen pixels, kept current via ResizeObserver. */
  boxSize: Size;
  /** Called synchronously when two background touches begin a pinch. */
  pinchStartRef: React.RefObject<(() => void) | null>;
  pinchingRef: React.RefObject<boolean>;
  /** Put a world-space point in the middle of the viewport (minimap navigation). */
  centerOn: (center: { x: number; y: number }) => void;
}

/** Camera state bound to a container element, with wheel-zoom + fitting. */
export function useViewport(
  containerRef: RefObject<HTMLElement | null>,
  nodes: readonly NodeData[],
): Viewport {
  const [view, setView] = useState<View>(IDENTITY_VIEW);
  const pinchStartRef = useRef<(() => void) | null>(null);
  const pinchingRef = useRef(false);
  const [boxSize, setBoxSize] = useState<Size>({ width: 0, height: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  const size = useCallback((): Size => {
    const el = containerRef.current;
    if (!el) return { width: 0, height: 0 };
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }, [containerRef]);

  const fit = useCallback(
    (target?: readonly NodeData[]) => setView(fitView(target ?? nodesRef.current, size())),
    [size],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      const { width, height } = size();
      setView((current) => zoomAt(current, factor, { x: width / 2, y: height / 2 }));
    },
    [size],
  );

  const centerOn = useCallback((center: { x: number; y: number }) => {
    setView((current) => {
      const { width, height } = boxSizeRef.current;
      return {
        z: current.z,
        x: width / 2 - center.x * current.z,
        y: height / 2 - center.y * current.z,
      };
    });
  }, []);

  // Track the container size so overlays (minimap, recentring) stay correct.
  const boxSizeRef = useRef(boxSize);
  boxSizeRef.current = boxSize;
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setBoxSize((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef]);

  // Zoom with the wheel, anchored at the pointer.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0015));
      setView((current) =>
        zoomAt(current, factor, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [containerRef]);

  /**
   * Pinch-zoom for touch.
   *
   * A phone has no wheel, so without this the canvas can only be panned. Two
   * pointers are tracked by id; the gesture zooms around their midpoint, which is
   * what the hand expects. One pointer is left to the canvas (pan and drags), so
   * this only ever engages at two.
   */
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const points = new Map<number, { x: number; y: number }>();
    let startDistance = 0;
    let startZoom = 1;
    let startView: View = IDENTITY_VIEW;
    let startAnchor = { x: 0, y: 0 };

    const distance = () => {
      const [a, b] = [...points.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || event.target !== el || points.size >= 2) return;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size === 2) {
        pinchingRef.current = true;
        pinchStartRef.current?.();
        startDistance = distance();
        const [a, b] = [...points.values()];
        const rect = el.getBoundingClientRect();
        if (a && b) {
          startAnchor = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
        }
        // Read the live view from the ref: `setView` is processed on the next
        // render, so capturing the start state inside its updater would leave the
        // gesture working from a stale (often identity) view.
        startView = viewRef.current;
        startZoom = startView.z;
      }
    };

    const onMove = (event: PointerEvent) => {
      if (!points.has(event.pointerId)) return;
      points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (points.size !== 2 || startDistance < 8) return;
      const [a, b] = [...points.values()];
      if (!a || !b) return;
      const rect = el.getBoundingClientRect();
      const factor = distance() / startDistance;
      const zoom = clamp(startZoom * factor, MIN_ZOOM, MAX_ZOOM);
      // Keep the original midpoint's world point under the current midpoint,
      // allowing the pair of fingers to translate as well as zoom.
      const anchor = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      const k = zoom / startView.z;
      setView({
        z: zoom,
        x: anchor.x - (startAnchor.x - startView.x) * k,
        y: anchor.y - (startAnchor.y - startView.y) * k,
      });
    };

    const onUp = (event: PointerEvent) => {
      points.delete(event.pointerId);
      if (points.size < 2) {
        startDistance = 0;
        pinchingRef.current = false;
      }
    };

    const reset = () => {
      points.clear();
      startDistance = 0;
      pinchingRef.current = false;
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", reset);
    return () => {
      reset();
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", reset);
    };
  }, [containerRef]);

  // Initial fit once layout is known.
  const fitOnce = useRef(fit);
  fitOnce.current = fit;
  useLayoutEffect(() => {
    fitOnce.current();
  }, []);

  return {
    view,
    viewRef,
    setView,
    fit,
    zoomBy,
    size,
    boxSize,
    centerOn,
    pinchStartRef,
    pinchingRef,
  };
}

/** Screen-space delta → world-space delta for the current zoom. */
export const worldDelta = (view: View, dx: number, dy: number) => ({
  x: dx / clamp(view.z, 0.01, 10),
  y: dy / clamp(view.z, 0.01, 10),
});
