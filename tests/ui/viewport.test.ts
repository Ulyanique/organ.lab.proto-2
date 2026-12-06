import { describe, expect, it } from "vitest";
import {
  IDENTITY_VIEW,
  MAX_ZOOM,
  MIN_ZOOM,
  cablePath,
  fitView,
  graphBounds,
  placeContextNode,
  screenToWorld,
  snap,
  snapPoint,
  worldToScreen,
  zoomAt,
} from "../../src/ui/lib/viewport";
import { createNode } from "../../src/graph/mutations";

describe("graphBounds", () => {
  it("includes node width and height", () => {
    const nodes = [createNode("clock", 10, 20, {}, "a"), createNode("organ", 110, 220, {}, "b")];
    const bounds = graphBounds(nodes);
    expect(bounds.minX).toBe(10);
    expect(bounds.maxX).toBe(110 + 236);
    expect(bounds.width).toBeGreaterThan(0);
    expect(bounds.height).toBeGreaterThan(0);
  });
});

describe("fitView", () => {
  it("returns identity for an empty patch or empty viewport", () => {
    expect(fitView([], { width: 800, height: 600 })).toBe(IDENTITY_VIEW);
    expect(fitView([createNode("clock", 0, 0)], { width: 0, height: 0 })).toBe(IDENTITY_VIEW);
  });

  it("never zooms beyond 100%", () => {
    const view = fitView([createNode("clock", 0, 0)], { width: 4000, height: 4000 });
    expect(view.z).toBeLessThanOrEqual(1);
  });

  it("respects the minimum zoom", () => {
    const nodes = [createNode("output", 0, 0), createNode("output", 100000, 100000)];
    expect(fitView(nodes, { width: 100, height: 100 }).z).toBe(MIN_ZOOM);
  });
});

describe("zoomAt", () => {
  it("keeps the anchor point stationary", () => {
    const view = { x: 40, y: 20, z: 1 };
    const anchor = { x: 100, y: 100 };
    const zoomed = zoomAt(view, 1.5, anchor);
    const before = screenToWorld(view, anchor);
    const after = screenToWorld(zoomed, anchor);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("clamps the zoom range", () => {
    expect(zoomAt({ x: 0, y: 0, z: 1 }, 100, { x: 0, y: 0 }).z).toBe(MAX_ZOOM);
    expect(zoomAt({ x: 0, y: 0, z: 1 }, 0.0001, { x: 0, y: 0 }).z).toBe(MIN_ZOOM);
  });

  it("is a no-op at the clamp limit", () => {
    const view = { x: 5, y: 5, z: MAX_ZOOM };
    expect(zoomAt(view, 2, { x: 1, y: 1 })).toBe(view);
  });
});

describe("coordinate conversion", () => {
  it("round-trips through screen and world space", () => {
    const view = { x: 30, y: -10, z: 1.25 };
    const point = { x: 123, y: 456 };
    const back = worldToScreen(view, screenToWorld(view, point));
    expect(back.x).toBeCloseTo(point.x, 6);
    expect(back.y).toBeCloseTo(point.y, 6);
  });
});

describe("cablePath", () => {
  it("emits a cubic bezier between the endpoints", () => {
    const d = cablePath({ x: 0, y: 0 }, { x: 100, y: 50 });
    expect(d.startsWith("M0 0 C")).toBe(true);
    expect(d.endsWith("100 50")).toBe(true);
  });
});

describe("snapping", () => {
  it("snaps coordinates to the nearest grid line", () => {
    expect(snap(0)).toBe(0);
    expect(snap(3)).toBe(0);
    expect(snap(5)).toBe(8);
    expect(snap(12)).toBe(16);
    expect(snap(-9)).toBe(-8);
    expect(snap(7, 4)).toBe(8);
  });

  it("snaps both axes of a point", () => {
    expect(snapPoint({ x: 5, y: 19 })).toEqual({ x: 8, y: 16 });
    expect(snapPoint({ x: 1, y: 1 }, 2)).toEqual({ x: 2, y: 2 });
  });
});

describe("context-menu placement", () => {
  it("preserves the clicked world point at arbitrary pan and zoom, snapping to the grid", () => {
    const view = { x: 120, y: -30, z: 1.5 };
    const anchor = screenToWorld(view, { x: 400, y: 300 });
    const result = placeContextNode(
      view,
      anchor,
      { width: 1000, height: 800 },
      { width: 200, height: 100 },
    );
    expect(result).toEqual(snapPoint(anchor));
    const screen = worldToScreen(view, result);
    expect(Math.abs(screen.x - 400)).toBeLessThanOrEqual(6);
    expect(Math.abs(screen.y - 300)).toBeLessThanOrEqual(6);
  });

  it("shifts nodes at the bottom right into view and handles small surfaces", () => {
    const view = { x: -20, y: 30, z: 1 };
    const anchor = screenToWorld(view, { x: 790, y: 590 });
    const result = placeContextNode(
      view,
      anchor,
      { width: 800, height: 600 },
      { width: 200, height: 100 },
    );
    const screen = worldToScreen(view, result);
    expect(screen.x + 200).toBeLessThanOrEqual(800);
    expect(screen.y + 100).toBeLessThanOrEqual(600);
    expect(
      placeContextNode(view, anchor, { width: 0, height: 0 }, { width: 200, height: 100 }),
    ).toEqual(snapPoint(anchor));
  });
});
