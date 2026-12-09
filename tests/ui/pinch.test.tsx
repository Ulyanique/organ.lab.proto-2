import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { useViewport } from "../../src/ui/hooks/useViewport";
import type { NodeData } from "../../src/graph/types";

/**
 * Pinch-zoom is the only way to change scale on a phone, so it is behaviour worth
 * pinning: two pointers spread apart must zoom in around their midpoint, and a
 * released finger must not leave the gesture armed.
 */
function Harness({ onReady }: { onReady: (api: ReturnType<typeof useViewport>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const viewport = useViewport(ref, [] as NodeData[]);
  onReady(viewport);
  return (
    <div ref={ref} data-canvas style={{ width: 800, height: 600 }}>
      <span>canvas</span>
    </div>
  );
}

/**
 * Dispatch inside `act`: the camera lives in React state, and without flushing
 * the update the assertions would read the pre-gesture view (they did, and the
 * failure looked like a broken hook).
 */
const pointer = (element: EventTarget, type: string, id: number, x: number, y: number) => {
  act(() => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { pointerId: id, pointerType: "touch", clientX: x, clientY: y });
    element.dispatchEvent(event);
  });
};

const mount = () => {
  let api!: ReturnType<typeof useViewport>;
  render(<Harness onReady={(value) => (api = value)} />);
  const canvas = document.querySelector("[data-canvas]")!;
  return { api, canvas };
};

describe("pinch zoom", () => {
  it("zooms in when two fingers spread apart", () => {
    const { api, canvas } = mount();
    const before = api.viewRef.current.z;

    pointer(canvas, "pointerdown", 1, 300, 300);
    pointer(canvas, "pointerdown", 2, 400, 300);
    pointer(canvas, "pointermove", 2, 500, 300);

    expect(api.viewRef.current.z).toBeGreaterThan(before);
  });

  it("zooms out when they close in", () => {
    const { api, canvas } = mount();
    const before = api.viewRef.current.z;

    pointer(canvas, "pointerdown", 1, 300, 300);
    pointer(canvas, "pointerdown", 2, 500, 300);
    pointer(canvas, "pointermove", 2, 350, 300);

    expect(api.viewRef.current.z).toBeLessThan(before);
  });

  it("ignores a single finger, which is for panning", () => {
    const { api, canvas } = mount();
    const before = api.viewRef.current.z;

    pointer(canvas, "pointerdown", 1, 300, 300);
    pointer(canvas, "pointermove", 1, 500, 300);

    expect(api.viewRef.current.z).toBe(before);
  });

  it("ignores a mouse, so dragging never fights the wheel", () => {
    const { api, canvas } = mount();
    const before = api.viewRef.current.z;
    act(() => {
      const event = new Event("pointerdown", { bubbles: true });
      Object.assign(event, { pointerId: 1, pointerType: "mouse", clientX: 300, clientY: 300 });
      canvas.dispatchEvent(event);
      const move = new Event("pointermove", { bubbles: true });
      Object.assign(move, { pointerId: 1, pointerType: "mouse", clientX: 600, clientY: 300 });
      canvas.dispatchEvent(move);
    });
    expect(api.viewRef.current.z).toBe(before);
  });

  it("stays within the zoom limits", () => {
    const { api, canvas } = mount();
    pointer(canvas, "pointerdown", 1, 400, 300);
    pointer(canvas, "pointerdown", 2, 401, 300);
    // An absurd spread must clamp, not explode the camera.
    pointer(canvas, "pointermove", 2, 40000, 300);
    expect(api.viewRef.current.z).toBeLessThanOrEqual(1.6);
  });

  it("keeps the original midpoint under the fingers when both translate", () => {
    const { api, canvas } = mount();
    const initial = { ...api.viewRef.current };
    pointer(canvas, "pointerdown", 1, 100, 100);
    pointer(canvas, "pointerdown", 2, 200, 100);
    pointer(window, "pointermove", 1, 150, 120);
    pointer(window, "pointermove", 2, 250, 120);
    expect(api.viewRef.current.z).toBeCloseTo(initial.z);
    expect(api.viewRef.current.x).toBeCloseTo(initial.x + 50);
    expect(api.viewRef.current.y).toBeCloseTo(initial.y + 20);
  });

  it("anchors the initial midpoint through a changing spread", () => {
    const { api, canvas } = mount();
    const initial = { ...api.viewRef.current };
    pointer(canvas, "pointerdown", 1, 100, 100);
    pointer(canvas, "pointerdown", 2, 200, 100);
    pointer(window, "pointermove", 2, 250, 100);
    const scale = api.viewRef.current.z / initial.z;
    expect(api.viewRef.current.x).toBeCloseTo(175 - (150 - initial.x) * scale);
    expect(api.viewRef.current.y).toBeCloseTo(100 - (100 - initial.y) * scale);
  });

  it("releases a pointer outside the canvas and accepts a new pinch", () => {
    const { api, canvas } = mount();
    pointer(canvas, "pointerdown", 1, 100, 100);
    pointer(canvas, "pointerdown", 2, 200, 100);
    pointer(window, "pointerup", 2, 200, 100);
    expect(api.pinchingRef.current).toBe(false);
    pointer(canvas, "pointerdown", 3, 200, 100);
    pointer(window, "pointermove", 3, 250, 100);
    expect(api.viewRef.current.z).toBeGreaterThan(1);
    pointer(window, "pointercancel", 3, 250, 100);
    expect(api.pinchingRef.current).toBe(false);
  });

  it("clears tracked pointers if the window loses focus", () => {
    const { api, canvas } = mount();
    pointer(canvas, "pointerdown", 1, 100, 100);
    pointer(canvas, "pointerdown", 2, 200, 100);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(api.pinchingRef.current).toBe(false);
    const before = { ...api.viewRef.current };
    pointer(window, "pointermove", 2, 300, 100);
    expect(api.viewRef.current).toEqual(before);
    pointer(canvas, "pointerdown", 3, 100, 100);
    pointer(canvas, "pointerdown", 4, 200, 100);
    pointer(window, "pointermove", 4, 250, 100);
    expect(api.viewRef.current.z).toBeGreaterThan(before.z);
  });

  it("re-arms cleanly after a finger is lifted", () => {
    const { api, canvas } = mount();
    pointer(canvas, "pointerdown", 1, 300, 300);
    pointer(canvas, "pointerdown", 2, 400, 300);
    pointer(canvas, "pointerup", 2, 400, 300);
    const afterRelease = api.viewRef.current.z;

    // One finger left: moving it must not keep zooming.
    pointer(canvas, "pointermove", 1, 700, 300);
    expect(api.viewRef.current.z).toBe(afterRelease);
  });
});
