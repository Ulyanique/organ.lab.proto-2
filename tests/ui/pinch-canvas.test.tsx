import { useRef } from "react";
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PatchCanvas } from "../../src/ui/components/PatchCanvas";
import { useViewport } from "../../src/ui/hooks/useViewport";
import type { Selection } from "../../src/ui/lib/selection";

function Harness({ onSelect }: { onSelect: (selection: Selection) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const viewport = useViewport(ref, []);
  return (
    <PatchCanvas
      graph={{ nodes: [], edges: [] }}
      containerRef={ref}
      view={viewport.view}
      onViewChange={viewport.setView}
      pinchStartRef={viewport.pinchStartRef}
      pinchingRef={viewport.pinchingRef}
      onMove={() => {}}
      onMoveMany={() => {}}
      onParams={() => {}}
      onRemove={() => {}}
      onConnect={() => {}}
      onRewire={() => {}}
      onDisconnect={() => {}}
      onZoomBy={viewport.zoomBy}
      onFit={viewport.fit}
      selection={{ ids: [], primary: null }}
      onSelect={onSelect}
      size={{ width: 800, height: 600 }}
      onNavigate={viewport.centerOn}
    />
  );
}

function touch(canvas: Element, type: string, id: number, x: number, y: number) {
  act(() => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      pointerId: id,
      pointerType: "touch",
      button: 0,
      clientX: x,
      clientY: y,
    });
    canvas.dispatchEvent(event);
  });
}

function transform(canvas: Element) {
  return (canvas.firstElementChild as HTMLElement).style.transform;
}

describe("pinch and canvas pan", () => {
  it("cancels the first pan when a pinch starts without clearing selection or jumping back", () => {
    const onSelect = vi.fn();
    const { container } = render(<Harness onSelect={onSelect} />);
    const canvas = container.querySelector("[data-bg]")!;
    touch(canvas, "pointerdown", 1, 100, 100);
    touch(canvas, "pointermove", 1, 120, 100);
    const beforePinch = transform(canvas);
    touch(canvas, "pointerdown", 2, 220, 100);
    touch(canvas, "pointermove", 1, 70, 100);
    const duringPinch = transform(canvas);
    expect(duringPinch).not.toBe(beforePinch);
    expect(duringPinch).toContain("scale(1.5)");
    touch(canvas, "pointerup", 2, 220, 100);
    touch(canvas, "pointermove", 1, 60, 100);
    touch(canvas, "pointerup", 1, 60, 100);
    expect(transform(canvas)).toBe(duringPinch);
    expect(onSelect).not.toHaveBeenCalled();
    touch(canvas, "pointerdown", 3, 100, 100);
    touch(canvas, "pointermove", 3, 130, 100);
    touch(canvas, "pointerup", 3, 130, 100);
    expect(transform(canvas)).not.toBe(duringPinch);
  });

  it("does not open a long-press menu while holding a pinch still", () => {
    vi.useFakeTimers();
    try {
      const { container, unmount } = render(<Harness onSelect={vi.fn()} />);
      const canvas = container.querySelector("[data-bg]")!;
      touch(canvas, "pointerdown", 1, 100, 100);
      touch(canvas, "pointerdown", 2, 220, 100);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(container.querySelector('[role="menu"]')).toBeNull();
      touch(canvas, "pointerup", 1, 100, 100);
      touch(canvas, "pointerup", 2, 220, 100);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not start pinch zoom from a canvas control", () => {
    const { container } = render(<Harness onSelect={vi.fn()} />);
    const canvas = container.querySelector("[data-bg]")!;
    const button = container.querySelector("button")!;
    const before = transform(canvas);
    touch(button, "pointerdown", 1, 100, 100);
    touch(canvas, "pointerdown", 2, 220, 100);
    touch(canvas, "pointermove", 2, 300, 100);
    touch(canvas, "pointerup", 2, 300, 100);
    touch(button, "pointerup", 1, 100, 100);
    expect(transform(canvas)).toContain("scale(1)");
    expect(before).toContain("scale(1)");
  });
});
