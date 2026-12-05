import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { clamp } from "../../core/math";
import type { NodeData, View } from "../../graph/types";
import { IDENTITY_VIEW, fitView, zoomAt, type Size } from "../lib/viewport";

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
  /** Put a world-space point in the middle of the viewport (minimap navigation). */
  centerOn: (center: { x: number; y: number }) => void;
}

/** Camera state bound to a container element, with wheel-zoom + fitting. */
export function useViewport(
  containerRef: RefObject<HTMLElement | null>,
  nodes: readonly NodeData[],
): Viewport {
  const [view, setView] = useState<View>(IDENTITY_VIEW);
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

  // Initial fit once layout is known.
  const fitOnce = useRef(fit);
  fitOnce.current = fit;
  useLayoutEffect(() => {
    fitOnce.current();
  }, []);

  return { view, viewRef, setView, fit, zoomBy, size, boxSize, centerOn };
}

/** Screen-space delta → world-space delta for the current zoom. */
export const worldDelta = (view: View, dx: number, dy: number) => ({
  x: dx / clamp(view.z, 0.01, 10),
  y: dy / clamp(view.z, 0.01, 10),
});
