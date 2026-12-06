/**
 * Camera math for the patch canvas: fitting, zooming around a cursor,
 * and screen↔world conversion. Pure functions, trivially testable.
 */
import { clamp, snapValue } from "../../core/math";
import { SPECS, nodeHeight } from "../../graph/spec";
import type { NodeData, View } from "../../graph/types";

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 1.6;
const FIT_PADDING = 36;

export const IDENTITY_VIEW: View = { x: 0, y: 0, z: 1 };

export interface Size {
  width: number;
  height: number;
}

/** Bounding box of a node set in world coordinates. */
export function graphBounds(nodes: readonly NodeData[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const spec = SPECS[node.type];
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + spec.width);
    maxY = Math.max(maxY, node.y + nodeHeight(spec));
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Camera that centres the whole patch inside a viewport. */
export function fitView(nodes: readonly NodeData[], viewport: Size): View {
  if (nodes.length === 0 || viewport.width <= 0 || viewport.height <= 0) {
    return IDENTITY_VIEW;
  }
  const b = graphBounds(nodes);
  const z = clamp(
    Math.min(
      (viewport.width - FIT_PADDING * 2) / b.width,
      (viewport.height - FIT_PADDING * 2) / b.height,
    ),
    MIN_ZOOM,
    1,
  );
  return {
    z,
    x: (viewport.width - b.width * z) / 2 - b.minX * z,
    y: (viewport.height - b.height * z) / 2 - b.minY * z,
  };
}

/** Zoom while keeping the world point under `anchor` stationary. */
export function zoomAt(view: View, factor: number, anchor: { x: number; y: number }): View {
  const z = clamp(view.z * factor, MIN_ZOOM, MAX_ZOOM);
  if (z === view.z) return view;
  const k = z / view.z;
  return {
    z,
    x: anchor.x - (anchor.x - view.x) * k,
    y: anchor.y - (anchor.y - view.y) * k,
  };
}

export const screenToWorld = (
  view: View,
  point: { x: number; y: number },
): { x: number; y: number } => ({
  x: (point.x - view.x) / view.z,
  y: (point.y - view.y) / view.z,
});

export const worldToScreen = (
  view: View,
  point: { x: number; y: number },
): { x: number; y: number } => ({
  x: point.x * view.z + view.x,
  y: point.y * view.z + view.y,
});

/** Place the node near a canvas-menu anchor, keeping it visible when it fits. */
export function placeContextNode(
  view: View,
  anchor: { x: number; y: number },
  viewport: Size,
  node: { width: number; height: number },
): { x: number; y: number } {
  if (viewport.width <= 0 || viewport.height <= 0) return snapPoint(anchor);
  const point = worldToScreen(view, anchor);
  const margin = 16;
  const x = clamp(point.x, margin, Math.max(margin, viewport.width - node.width * view.z - margin));
  const y = clamp(
    point.y,
    margin,
    Math.max(margin, viewport.height - node.height * view.z - margin),
  );
  return snapPoint(screenToWorld(view, { x, y }));
}

/** Cubic bezier path for a cable between two ports. */
export function cablePath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const dx = Math.max(50, Math.abs(to.x - from.x) * 0.5);
  return `M${from.x} ${from.y} C${from.x + dx} ${from.y} ${to.x - dx} ${to.y} ${to.x} ${to.y}`;
}

/** Grid step in world units; nodes snap to multiples of it while dragging. */
export const SNAP_STEP = 8;

/** Snap a single coordinate to the nearest grid line. */
export function snap(value: number, step: number = SNAP_STEP): number {
  return snapValue(value, step);
}

/** Snap a world point. */
export function snapPoint(point: { x: number; y: number }, step: number = SNAP_STEP) {
  return { x: snap(point.x, step), y: snap(point.y, step) };
}
