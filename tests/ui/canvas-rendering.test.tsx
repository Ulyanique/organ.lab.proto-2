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
    onRewire: vi.fn(),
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
    expect(common.onMoveMany).toHaveBeenCalledWith(
      [
        { id: "first", x: 120, y: 0 },
        { id: "second", x: 420, y: 0 },
      ],
      expect.any(Symbol),
    );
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
    expect(common.onDisconnect).not.toHaveBeenCalled();
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => null });
    try {
      act(() => {
        window.dispatchEvent(new Event("pointerup"));
      });
      expect(common.onDisconnect).toHaveBeenCalledWith("new-edge");
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });
});

describe("cable gesture lifecycle", () => {
  const pointer = (type: string, id: number) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { pointerId: id, button: 0, clientX: 50, clientY: 50 });
    return event;
  };

  it("ignores other pointers and clears the preview on cancellation without connecting", () => {
    const common = props();
    const source = createNode("filter", 0, 0, {}, "source");
    const target = createNode("output", 300, 0, {}, "target");
    const { container } = render(
      <PatchCanvas {...common} graph={{ nodes: [source, target], edges: [] }} />,
    );
    const output = container.querySelector('[data-node="source"][data-direction="out"]')!;
    const input = container.querySelector('[data-node="target"][data-direction="in"]')!;
    act(() => {
      output.dispatchEvent(pointer("pointerdown", 1));
      input.dispatchEvent(pointer("pointerdown", 2));
      window.dispatchEvent(pointer("pointercancel", 2));
    });
    expect(container.querySelector('path[stroke="#ffffff"]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(pointer("pointercancel", 1));
    });
    expect(container.querySelector('path[stroke="#ffffff"]')).toBeNull();
    expect(common.onConnect).not.toHaveBeenCalled();
    expect(common.onDisconnect).not.toHaveBeenCalled();
  });

  it("connects only when the initiating pointer is released and allows another drag", () => {
    const common = props();
    const source = createNode("filter", 0, 0, {}, "source");
    const target = createNode("output", 300, 0, {}, "target");
    const { container } = render(
      <PatchCanvas {...common} graph={{ nodes: [source, target], edges: [] }} />,
    );
    const output = container.querySelector('[data-node="source"][data-direction="out"]')!;
    const input = container.querySelector('[data-node="target"][data-direction="in"]')!;
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => input });
    try {
      act(() => {
        output.dispatchEvent(pointer("pointerdown", 1));
        window.dispatchEvent(pointer("pointerup", 2));
      });
      expect(common.onConnect).not.toHaveBeenCalled();
      expect(container.querySelector('path[stroke="#ffffff"]')).not.toBeNull();
      act(() => {
        window.dispatchEvent(pointer("pointerup", 1));
      });
      expect(common.onConnect).toHaveBeenCalledWith(
        { node: "source", port: 0, dir: "out" },
        { node: "target", port: 0, dir: "in" },
      );
      act(() => {
        output.dispatchEvent(pointer("pointerdown", 3));
        window.dispatchEvent(pointer("pointercancel", 3));
      });
      expect(common.onConnect).toHaveBeenCalledTimes(1);
      expect(container.querySelector('path[stroke="#ffffff"]')).toBeNull();
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("preserves a connected input on cancel or blur and commits a drop once", () => {
    const common = props();
    const source = createNode("filter", 0, 0, {}, "source");
    const first = createNode("output", 300, 0, {}, "first");
    const second = createNode("output", 600, 0, {}, "second");
    const graph: Graph = {
      nodes: [source, first, second],
      edges: [{ id: "edge", from: "source", fromPort: 0, to: "first", toPort: 0 }],
    };
    const { container } = render(<PatchCanvas {...common} graph={graph} />);
    const from = container.querySelector('[data-node="first"][data-direction="in"]')!;
    const to = container.querySelector('[data-node="second"][data-direction="in"]')!;
    const original = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => to });
    try {
      act(() => {
        from.dispatchEvent(pointer("pointerdown", 1));
      });
      expect(container.querySelector('[data-edge-id="edge"]')).toBeNull();
      expect(common.onDisconnect).not.toHaveBeenCalled();
      act(() => {
        window.dispatchEvent(pointer("pointercancel", 1));
      });
      expect(container.querySelector('[data-edge-id="edge"]')).not.toBeNull();
      act(() => {
        from.dispatchEvent(pointer("pointerdown", 2));
        window.dispatchEvent(new Event("blur"));
      });
      expect(container.querySelector('[data-edge-id="edge"]')).not.toBeNull();
      expect(common.onRewire).not.toHaveBeenCalled();
      act(() => {
        from.dispatchEvent(pointer("pointerdown", 3));
        window.dispatchEvent(pointer("pointerup", 3));
      });
      expect(common.onDisconnect).not.toHaveBeenCalled();
      expect(common.onRewire).toHaveBeenCalledExactlyOnceWith("edge", {
        node: "second",
        port: 0,
        dir: "in",
      });
    } finally {
      if (original) Object.defineProperty(document, "elementFromPoint", original);
      else Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("clears an unfinished cable when the window loses focus", () => {
    const common = props();
    const source = createNode("filter", 0, 0, {}, "source");
    const { container } = render(
      <PatchCanvas {...common} graph={{ nodes: [source], edges: [] }} />,
    );
    const output = container.querySelector('[data-node="source"][data-direction="out"]')!;
    act(() => {
      output.dispatchEvent(pointer("pointerdown", 1));
    });
    expect(container.querySelector('path[stroke="#ffffff"]')).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(pointer("pointerup", 1));
    });
    expect(container.querySelector('path[stroke="#ffffff"]')).toBeNull();
    expect(common.onConnect).not.toHaveBeenCalled();
    act(() => {
      output.dispatchEvent(pointer("pointerdown", 2));
      window.dispatchEvent(pointer("pointercancel", 2));
    });
    expect(container.querySelector('path[stroke="#ffffff"]')).toBeNull();
  });

  it("removes global listeners when unmounted during a cable drag", () => {
    const common = props();
    const source = createNode("filter", 0, 0, {}, "source");
    const { container, unmount } = render(
      <PatchCanvas {...common} graph={{ nodes: [source], edges: [] }} />,
    );
    const output = container.querySelector('[data-node="source"][data-direction="out"]')!;
    act(() => {
      output.dispatchEvent(pointer("pointerdown", 1));
    });
    unmount();
    act(() => {
      window.dispatchEvent(pointer("pointermove", 1));
      window.dispatchEvent(pointer("pointerup", 1));
      window.dispatchEvent(pointer("pointercancel", 1));
    });
    expect(common.onConnect).not.toHaveBeenCalled();
  });
});

describe("canvas drag lifecycle", () => {
  const pointer = (type: string, id: number, x = 0, y = 0, shiftKey = false) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      pointerId: id,
      pointerType: "mouse",
      button: 0,
      clientX: x,
      clientY: y,
      shiftKey,
    });
    return event;
  };

  it("cancels marquee without changing selection and ignores other pointers", () => {
    const common = props();
    const { container } = render(<PatchCanvas {...common} graph={{ nodes: [], edges: [] }} />);
    const canvas = container.querySelector("[data-bg]")!;
    act(() => {
      canvas.dispatchEvent(pointer("pointerdown", 1, 0, 0, true));
      window.dispatchEvent(pointer("pointermove", 1, 40, 40));
      window.dispatchEvent(pointer("pointerup", 2, 40, 40));
    });
    expect(container.querySelector("[data-marquee]")).not.toBeNull();
    expect(common.onSelect).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(pointer("pointercancel", 1));
      window.dispatchEvent(pointer("pointerup", 1, 40, 40));
    });
    expect(container.querySelector("[data-marquee]")).toBeNull();
    expect(common.onSelect).not.toHaveBeenCalled();
  });

  it("stops panning when cancelled and does not treat cancellation as a click", () => {
    const common = props();
    const { container } = render(<PatchCanvas {...common} graph={{ nodes: [], edges: [] }} />);
    const canvas = container.querySelector("[data-bg]")!;
    act(() => {
      canvas.dispatchEvent(pointer("pointerdown", 1));
      window.dispatchEvent(pointer("pointermove", 2, 20, 0));
      window.dispatchEvent(pointer("pointercancel", 1));
      window.dispatchEvent(pointer("pointermove", 1, 40, 0));
      window.dispatchEvent(pointer("pointerup", 1));
    });
    expect(common.onViewChange).not.toHaveBeenCalled();
    expect(common.onSelect).not.toHaveBeenCalled();
  });

  it("clears an unfinished marquee on blur without selecting nodes", () => {
    const common = props();
    const { container } = render(<PatchCanvas {...common} graph={{ nodes: [], edges: [] }} />);
    const canvas = container.querySelector("[data-bg]")!;
    act(() => {
      canvas.dispatchEvent(pointer("pointerdown", 1, 0, 0, true));
      window.dispatchEvent(pointer("pointermove", 1, 40, 40));
    });
    expect(container.querySelector("[data-marquee]")).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(pointer("pointerup", 1, 40, 40));
    });
    expect(container.querySelector("[data-marquee]")).toBeNull();
    expect(common.onSelect).not.toHaveBeenCalled();
  });

  it("stops a pan on blur without clearing the selection", () => {
    const common = props();
    const { container } = render(<PatchCanvas {...common} graph={{ nodes: [], edges: [] }} />);
    const canvas = container.querySelector("[data-bg]")!;
    act(() => {
      canvas.dispatchEvent(pointer("pointerdown", 1));
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(pointer("pointermove", 1, 40, 0));
      window.dispatchEvent(pointer("pointerup", 1));
    });
    expect(common.onViewChange).not.toHaveBeenCalled();
    expect(common.onSelect).not.toHaveBeenCalled();
  });

  it("does not open a delayed long-press menu after blur", () => {
    vi.useFakeTimers();
    try {
      const common = props();
      const { container, unmount } = render(
        <PatchCanvas {...common} onCommand={vi.fn()} graph={{ nodes: [], edges: [] }} />,
      );
      const canvas = container.querySelector("[data-bg]")!;
      const down = pointer("pointerdown", 1);
      Object.defineProperty(down, "pointerType", { value: "touch" });
      act(() => {
        canvas.dispatchEvent(down);
        window.dispatchEvent(new Event("blur"));
        vi.advanceTimersByTime(500);
      });
      expect(container.querySelector('[role="menu"]')).toBeNull();
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not move a node after focus is lost", () => {
    const common = props();
    const node = createNode("output", 0, 0, {}, "first");
    const { container } = render(<PatchCanvas {...common} graph={{ nodes: [node], edges: [] }} />);
    const header = container.querySelector('[data-node-id="first"] > div')!;
    act(() => {
      header.dispatchEvent(pointer("pointerdown", 1));
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(pointer("pointermove", 1, 40, 0));
      window.dispatchEvent(pointer("pointerup", 1));
    });
    expect(common.onMove).not.toHaveBeenCalled();
  });

  it("stops moving nodes after cancellation and removes listeners on unmount", () => {
    const common = props();
    const node = createNode("output", 0, 0, {}, "first");
    const { container, unmount } = render(
      <PatchCanvas {...common} graph={{ nodes: [node], edges: [] }} />,
    );
    const header = container.querySelector('[data-node-id="first"] > div')!;
    act(() => {
      header.dispatchEvent(pointer("pointerdown", 1));
      window.dispatchEvent(pointer("pointermove", 1, 20, 0));
      window.dispatchEvent(pointer("pointercancel", 1));
      window.dispatchEvent(pointer("pointermove", 1, 40, 0));
    });
    expect(common.onMove).toHaveBeenCalledTimes(1);
    act(() => {
      header.dispatchEvent(pointer("pointerdown", 2));
    });
    unmount();
    act(() => {
      window.dispatchEvent(pointer("pointermove", 2, 60, 0));
      window.dispatchEvent(pointer("pointerup", 2));
    });
    expect(common.onMove).toHaveBeenCalledTimes(1);
  });
});
