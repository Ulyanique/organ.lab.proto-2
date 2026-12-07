import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { createNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";
import { PatchCanvas } from "../../src/ui/components/PatchCanvas";

const calls = vi.hoisted(() => vi.fn());
vi.mock("../../src/ui/components/Spectrum", () => ({
  Spectrum: ({ nodeId }: { nodeId: string }) => {
    calls(nodeId);
    return null;
  },
}));

function props() {
  return {
    containerRef: createRef<HTMLDivElement>(),
    view: { x: 0, y: 0, z: 1 },
    onViewChange: vi.fn(),
    onMove: vi.fn(),
    onParams: vi.fn(),
    onRemove: vi.fn(),
    onConnect: vi.fn(),
    onDisconnect: vi.fn(),
    onZoomBy: vi.fn(),
    onFit: vi.fn(),
    selection: { ids: [], primary: null },
    onSelect: vi.fn(),
    onMoveMany: vi.fn(),
    size: { width: 800, height: 600 },
    onNavigate: vi.fn(),
  };
}

describe("memoized canvas gestures", () => {
  it("does not rerender unrelated nodes for a parameter edit", () => {
    calls.mockClear();
    const first = createNode("output", 0, 0, {}, "first");
    const second = createNode("output", 300, 0, {}, "second");
    const graph: Graph = { nodes: [first, second], edges: [] };
    const common = props();
    const { rerender } = render(<PatchCanvas {...common} graph={graph} />);
    expect(calls.mock.calls.filter(([id]) => id === "second")).toHaveLength(1);
    const changed = {
      ...graph,
      nodes: [{ ...first, params: { ...first.params, level: 0.3 } }, second],
    };
    rerender(<PatchCanvas {...common} graph={changed} />);
    expect(calls.mock.calls.filter(([id]) => id === "first")).toHaveLength(2);
    expect(calls.mock.calls.filter(([id]) => id === "second")).toHaveLength(1);
  });

  it("uses the latest selection, positions and zoom when starting a group drag", () => {
    const first = createNode("output", 0, 0, {}, "first");
    const second = createNode("output", 300, 0, {}, "second");
    const common = props();
    const { container, rerender } = render(
      <PatchCanvas {...common} graph={{ nodes: [first, second], edges: [] }} />,
    );
    rerender(
      <PatchCanvas
        {...common}
        view={{ x: 0, y: 0, z: 2 }}
        selection={{ ids: ["first", "second"], primary: "first" }}
        graph={{
          nodes: [
            { ...first, x: 100 },
            { ...second, x: 400 },
          ],
          edges: [],
        }}
      />,
    );
    const header = container.querySelector('[data-node-id="first"] > div')!;
    const down = new Event("pointerdown", { bubbles: true, cancelable: true });
    Object.assign(down, { button: 0, clientX: 0, clientY: 0 });
    const move = new Event("pointermove");
    Object.assign(move, { clientX: 40, clientY: 0 });
    act(() => {
      header.dispatchEvent(down);
      window.dispatchEvent(move);
      window.dispatchEvent(new Event("pointerup"));
    });
    expect(common.onMoveMany).toHaveBeenCalledWith([
      { id: "first", x: 120, y: 0 },
      { id: "second", x: 420, y: 0 },
    ]);
    expect(common.onMove).not.toHaveBeenCalled();
  });

  it("uses the latest connections when starting a port drag after a graph update", () => {
    const first = createNode("filter", 0, 0, {}, "source");
    const second = createNode("output", 300, 0, {}, "target");
    const common = props();
    const { container, rerender } = render(
      <PatchCanvas {...common} graph={{ nodes: [first, second], edges: [] }} />,
    );
    rerender(
      <PatchCanvas
        {...common}
        graph={{
          nodes: [first, second],
          edges: [{ id: "new-edge", from: "source", fromPort: 0, to: "target", toPort: 0 }],
        }}
      />,
    );
    const input = container.querySelector('[data-node="target"][data-direction="in"]')!;
    const event = new Event("pointerdown", { bubbles: true, cancelable: true });
    Object.assign(event, { button: 0, clientX: 100, clientY: 100 });
    act(() => {
      input.dispatchEvent(event);
    });
    expect(common.onDisconnect).toHaveBeenCalledWith("new-edge");
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => null });
    try {
      act(() => {
        window.dispatchEvent(new Event("pointerup"));
      });
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });
});
