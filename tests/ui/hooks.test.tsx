import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePatchHistory } from "../../src/ui/hooks/usePatchHistory";
import { useEngineStatus } from "../../src/ui/hooks/useEngineStatus";
import { useHotkeys } from "../../src/ui/hooks/useHotkeys";
import { useLatest } from "../../src/ui/hooks/useLatest";
import { useViewport, worldDelta } from "../../src/ui/hooks/useViewport";
import { frameSubscriberCount, subscribeFrame } from "../../src/ui/lib/ticker";
import { buildDefaultGraph } from "../../src/graph/presets";
import type { EngineStatus } from "../../src/audio/types";

describe("usePatchHistory", () => {
  it("applies actions and supports undo/redo", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    expect(result.current.canUndo).toBe(false);

    act(() => result.current.dispatch({ type: "node/remove", id: "out" }));
    expect(result.current.graph.nodes.some((n) => n.id === "out")).toBe(false);
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    expect(result.current.graph.nodes.some((n) => n.id === "out")).toBe(true);
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.graph.nodes.some((n) => n.id === "out")).toBe(false);
  });

  it("coalesces only consecutive actions with the same gesture token", () => {
    const initial = buildDefaultGraph();
    const { result } = renderHook(() => usePatchHistory(initial));
    const first = Symbol("first drag");
    act(() => {
      result.current.dispatchGrouped({ type: "node/move", id: "clock", x: 10, y: 10 }, first);
      result.current.dispatchGrouped({ type: "node/move", id: "clock", x: 20, y: 20 }, first);
      result.current.dispatch({ type: "node/params", id: "clock", patch: { bpm: 90 } });
      result.current.dispatchGrouped({ type: "node/move", id: "clock", x: 30, y: 30 }, first);
    });
    act(() => result.current.undo());
    expect(result.current.graph.nodes.find((node) => node.id === "clock")?.x).toBe(20);
    act(() => result.current.undo());
    expect(result.current.graph.nodes.find((node) => node.id === "clock")?.params.bpm).not.toBe(90);
    act(() => result.current.undo());
    expect(result.current.graph).toBe(initial);
    expect(result.current.canUndo).toBe(false);
  });

  it("restores undo and redo when a grouped move returns to its starting position", () => {
    const initial = buildDefaultGraph();
    const { result } = renderHook(() => usePatchHistory(initial));
    act(() => result.current.dispatch({ type: "node/remove", id: "out" }));
    act(() => result.current.undo());
    const start = result.current.graph.nodes.find((node) => node.id === "clock")!;
    const token = Symbol("drag");
    act(() =>
      result.current.dispatchGrouped(
        { type: "node/move", id: "clock", x: start.x + 24, y: start.y },
        token,
      ),
    );
    expect(result.current.canRedo).toBe(false);
    act(() =>
      result.current.dispatchGrouped(
        { type: "node/move", id: "clock", x: start.x, y: start.y },
        token,
      ),
    );
    expect(result.current.graph).toBe(initial);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redo());
    expect(result.current.graph.nodes.some((node) => node.id === "out")).toBe(false);
  });

  it("continues a gesture after returning to its start without losing its baseline", () => {
    const initial = buildDefaultGraph();
    const { result } = renderHook(() => usePatchHistory(initial));
    const start = initial.nodes.find((node) => node.id === "clock")!;
    const token = Symbol("drag");
    act(() => {
      result.current.dispatchGrouped(
        { type: "node/move", id: "clock", x: start.x + 24, y: start.y },
        token,
      );
      result.current.dispatchGrouped(
        { type: "node/move", id: "clock", x: start.x, y: start.y },
        token,
      );
      result.current.dispatchGrouped(
        { type: "node/move", id: "clock", x: start.x + 48, y: start.y },
        token,
      );
    });
    expect(result.current.graph.nodes.find((node) => node.id === "clock")?.x).toBe(start.x + 48);
    act(() => result.current.undo());
    expect(result.current.graph).toBe(initial);
    expect(result.current.canUndo).toBe(false);
  });

  it("recognizes restored array-valued parameters in a grouped gesture", () => {
    const initial = buildDefaultGraph();
    const organ = initial.nodes.find((node) => node.type === "organ")!;
    const bars = organ.params.bars as number[];
    const { result } = renderHook(() => usePatchHistory(initial));
    const token = Symbol("drawbar");
    act(() => {
      result.current.dispatchGrouped(
        { type: "node/params", id: organ.id, patch: { bars: [0, ...bars.slice(1)] } },
        token,
      );
      result.current.dispatchGrouped(
        { type: "node/params", id: organ.id, patch: { bars: [...bars] } },
        token,
      );
    });
    expect(result.current.graph).toBe(initial);
    expect(result.current.canUndo).toBe(false);
  });

  it("does not discard older history at the limit when a gesture returns to start", () => {
    const initial = buildDefaultGraph();
    const { result } = renderHook(() => usePatchHistory(initial));
    act(() => {
      for (let x = 1; x <= 100; x++)
        result.current.dispatch({ type: "node/move", id: "clock", x, y: 0 });
    });
    const token = Symbol("drag");
    act(() => {
      result.current.dispatchGrouped({ type: "node/move", id: "clock", x: 120, y: 0 }, token);
      result.current.dispatchGrouped({ type: "node/move", id: "clock", x: 100, y: 0 }, token);
    });
    act(() => {
      for (let i = 0; i < 100; i++) result.current.undo();
    });
    expect(result.current.graph).toBe(initial);
    expect(result.current.canUndo).toBe(false);
  });

  it("does not record transient actions", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    act(() => result.current.applyTransient({ type: "node/move", id: "clock", x: 1, y: 1 }));
    expect(result.current.canUndo).toBe(false);
  });

  it("ignores no-op actions", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    const before = result.current.graph;
    act(() => result.current.dispatch({ type: "node/move", id: "ghost", x: 0, y: 0 }));
    expect(result.current.graph).toBe(before);
    expect(result.current.canUndo).toBe(false);
  });

  it("labels the next undo and redo steps", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    expect(result.current.undoLabel).toBeNull();
    expect(result.current.redoLabel).toBeNull();

    act(() => result.current.dispatch({ type: "node/removeMany", ids: ["flt", "dly"] }));
    expect(result.current.undoLabel).toBe("Удалено 2 узла");
    expect(result.current.snapshot.entries).toHaveLength(1);

    act(() => result.current.undo());
    expect(result.current.undoLabel).toBeNull();
    expect(result.current.redoLabel).toBe("Удалено 2 узла");
    // Redo steps are still listed, dimmed, in the panel.
    expect(result.current.snapshot.entries[0]).toMatchObject({ direction: "future" });
  });

  it("resets to a new graph as an undoable step", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    act(() => result.current.reset({ nodes: [], edges: [] }));
    expect(result.current.graph.nodes).toHaveLength(0);
    expect(result.current.canUndo).toBe(true);
  });

  it("undo/redo are safe at the boundaries", () => {
    const { result } = renderHook(() => usePatchHistory(buildDefaultGraph()));
    act(() => result.current.undo());
    act(() => result.current.redo());
    expect(result.current.graph.nodes.length).toBeGreaterThan(0);
  });
});

describe("useEngineStatus", () => {
  it("polls the engine and floors elapsed time", () => {
    vi.useFakeTimers();
    const status: EngineStatus = {
      running: true,
      elapsed: 12.9,
      key: "D",
      chord: "Dm",
      voices: 1,
      schedulerDelayMs: null,
      schedulerWarning: false,
    };
    const source = { running: true, status: () => ({ ...status }) };
    const { result } = renderHook(() => useEngineStatus(source, 100));
    act(() => {
      vi.advanceTimersByTime(110);
    });
    expect(result.current.elapsed).toBe(12);
    expect(result.current.chord).toBe("Dm");
    vi.useRealTimers();
  });

  it("updates when the warning changes even if the maximum delay is unchanged", () => {
    vi.useFakeTimers();
    let warning = false;
    const source = {
      running: true,
      status: (): EngineStatus => ({
        running: true,
        elapsed: 1,
        key: "D",
        chord: "Dm",
        voices: 1,
        schedulerDelayMs: 150,
        schedulerWarning: warning,
      }),
    };
    const { result } = renderHook(() => useEngineStatus(source, 100));
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.schedulerWarning).toBe(false);
    warning = true;
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(result.current.schedulerWarning).toBe(true);
    vi.useRealTimers();
  });

  it("keeps the previous object when nothing changed", () => {
    vi.useFakeTimers();
    const source = {
      running: false,
      status: () => ({
        running: false,
        elapsed: 0,
        key: "—",
        chord: "—",
        voices: 0,
        schedulerDelayMs: null,
        schedulerWarning: false,
      }),
    };
    const { result } = renderHook(() => useEngineStatus(source, 100));
    const first = result.current;
    act(() => {
      vi.advanceTimersByTime(110);
    });
    expect(result.current).toBe(first);
    vi.useRealTimers();
  });
});

describe("ticker", () => {
  it("subscribes and unsubscribes", () => {
    const before = frameSubscriberCount();
    const unsubscribe = subscribeFrame(() => undefined);
    expect(frameSubscriberCount()).toBe(before + 1);
    unsubscribe();
    expect(frameSubscriberCount()).toBe(before);
  });
});

describe("useHotkeys", () => {
  const fire = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);

  it("routes space, undo, redo and fit to the handlers", () => {
    const handlers = {
      onToggle: vi.fn(),
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onFit: vi.fn(),
    };
    renderHook(() => useHotkeys(handlers));

    fire({ code: "Space" });
    fire({ key: "z", ctrlKey: true });
    fire({ key: "z", ctrlKey: true, shiftKey: true });
    fire({ key: "y", metaKey: true });
    fire({ key: "f" });

    expect(handlers.onToggle).toHaveBeenCalledTimes(1);
    expect(handlers.onUndo).toHaveBeenCalledTimes(1);
    expect(handlers.onRedo).toHaveBeenCalledTimes(2);
    expect(handlers.onFit).toHaveBeenCalledTimes(1);
  });

  it("routes copy, paste, duplicate and the palette shortcut", () => {
    const handlers = {
      onCopy: vi.fn(),
      onPaste: vi.fn(),
      onDuplicate: vi.fn(),
      onPalette: vi.fn(),
    };
    renderHook(() => useHotkeys(handlers));

    fire({ key: "c", ctrlKey: true });
    fire({ key: "c", metaKey: true });
    fire({ key: "v", ctrlKey: true });
    fire({ key: "d", metaKey: true });
    fire({ key: "k", ctrlKey: true });

    expect(handlers.onCopy).toHaveBeenCalledTimes(2);
    expect(handlers.onPaste).toHaveBeenCalledTimes(1);
    expect(handlers.onDuplicate).toHaveBeenCalledTimes(1);
    expect(handlers.onPalette).toHaveBeenCalledTimes(1);
  });

  it("leaves the browser's own copy and paste alone when no handler is wired", () => {
    const handlers = { onToggle: vi.fn() };
    renderHook(() => useHotkeys(handlers));

    const copy = new KeyboardEvent("keydown", { key: "c", ctrlKey: true, cancelable: true });
    const paste = new KeyboardEvent("keydown", { key: "v", ctrlKey: true, cancelable: true });
    window.dispatchEvent(copy);
    window.dispatchEvent(paste);

    expect(copy.defaultPrevented).toBe(false);
    expect(paste.defaultPrevented).toBe(false);
  });

  it("lets Space activate a focused button without toggling transport", async () => {
    const toggle = vi.fn();
    const click = vi.fn();
    function Harness() {
      useHotkeys({ onToggle: toggle });
      return (
        <button onClick={click}>
          <span>Action</span>
        </button>
      );
    }
    const { getByRole } = render(<Harness />);
    getByRole("button").focus();
    await userEvent.keyboard(" ");
    expect(click).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("leaves Space to interactive roles and already handled events", () => {
    const toggle = vi.fn();
    renderHook(() => useHotkeys({ onToggle: toggle }));
    for (const role of ["button", "slider", "menuitem", "checkbox", "tab"]) {
      const element = document.createElement("div");
      element.setAttribute("role", role);
      document.body.append(element);
      const event = new KeyboardEvent("keydown", {
        code: "Space",
        bubbles: true,
        cancelable: true,
      });
      element.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      element.remove();
    }
    const handled = new KeyboardEvent("keydown", { code: "Space", cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("does not send shortcuts to the canvas while a modal dialog is open", () => {
    const handlers = {
      onDelete: vi.fn(),
      onNudge: vi.fn(),
      onToggle: vi.fn(),
      onUndo: vi.fn(),
      onPaste: vi.fn(),
    };
    renderHook(() => useHotkeys(handlers));
    const dialog = document.createElement("section");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    const button = document.createElement("button");
    dialog.append(button);
    document.body.append(dialog);
    try {
      for (const init of [
        { key: "Delete" },
        { key: "ArrowRight" },
        { code: "Space" },
        { key: "z", ctrlKey: true },
        { key: "v", ctrlKey: true },
      ]) {
        const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
        button.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
      }
      fire({ key: "Delete" });
      expect(handlers.onDelete).not.toHaveBeenCalled();
      expect(handlers.onNudge).not.toHaveBeenCalled();
      expect(handlers.onToggle).not.toHaveBeenCalled();
      expect(handlers.onUndo).not.toHaveBeenCalled();
      expect(handlers.onPaste).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }
    fire({ key: "Delete" });
    expect(handlers.onDelete).toHaveBeenCalledTimes(1);
  });

  it("ignores shortcuts inside nonmodal panels and context menus, but not outside them", () => {
    const remove = vi.fn();
    renderHook(() => useHotkeys({ onDelete: remove }));
    for (const kind of ["dialog", "menu"]) {
      const panel = document.createElement("div");
      if (kind === "dialog") panel.setAttribute("role", "dialog");
      else panel.setAttribute("data-context-menu", "");
      const child = document.createElement("button");
      panel.append(child);
      document.body.append(panel);
      const previousCalls = remove.mock.calls.length;
      fireEvent.keyDown(child, { key: "Delete" });
      expect(remove).toHaveBeenCalledTimes(previousCalls);
      fire({ key: "Delete" });
      panel.remove();
    }
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("does not consume Space when no transport handler is registered", () => {
    renderHook(() => useHotkeys({}));
    const event = new KeyboardEvent("keydown", { code: "Space", cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores auto-repeat and modifier-space", () => {
    const handlers = { onToggle: vi.fn() };
    renderHook(() => useHotkeys(handlers));
    fire({ code: "Space", repeat: true });
    fire({ code: "Space", ctrlKey: true });
    expect(handlers.onToggle).not.toHaveBeenCalled();
  });

  it("does nothing while the user is typing", () => {
    const handlers = { onToggle: vi.fn(), onUndo: vi.fn(), onFit: vi.fn() };
    renderHook(() => useHotkeys(handlers));
    const input = document.createElement("input");
    document.body.append(input);
    fireEvent.keyDown(input, { code: "Space" });
    fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    fireEvent.keyDown(input, { key: "f" });

    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.append(editable);
    fireEvent.keyDown(editable, { key: "f" });

    expect(handlers.onToggle).not.toHaveBeenCalled();
    expect(handlers.onUndo).not.toHaveBeenCalled();
    expect(handlers.onFit).not.toHaveBeenCalled();
    input.remove();
    editable.remove();
  });

  it("blurs the active element so space never re-triggers a button", () => {
    const handlers = { onToggle: vi.fn() };
    renderHook(() => useHotkeys(handlers));
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    fire({ code: "Space" });
    expect(document.activeElement).not.toBe(button);
    button.remove();
  });

  it("detaches the listener on unmount", () => {
    const handlers = { onFit: vi.fn() };
    const view = renderHook(() => useHotkeys(handlers));
    view.unmount();
    fire({ key: "f" });
    expect(handlers.onFit).not.toHaveBeenCalled();
  });
});

describe("useLatest", () => {
  it("always exposes the newest value without re-subscribing", () => {
    const { result, rerender } = renderHook(({ value }) => useLatest(value), {
      initialProps: { value: 1 },
    });
    const ref = result.current;
    expect(ref.current).toBe(1);
    rerender({ value: 2 });
    expect(result.current).toBe(ref);
    expect(ref.current).toBe(2);
  });
});

describe("useViewport", () => {
  const rect = { width: 800, height: 600, left: 0, top: 0 } as DOMRect;
  const makeContainer = () => {
    const element = document.createElement("div");
    element.getBoundingClientRect = () => rect;
    document.body.append(element);
    return element;
  };

  it("reports the container size and refits the camera", () => {
    const element = makeContainer();
    const ref = { current: element } as React.RefObject<HTMLDivElement | null>;
    const nodes = [{ id: "a", type: "clock" as const, x: 0, y: 0, params: {} }];
    const { result } = renderHook(() => useViewport(ref, nodes));

    expect(result.current.size()).toEqual({ width: 800, height: 600 });
    act(() => result.current.fit());
    expect(result.current.view.z).toBeGreaterThan(0);
    element.remove();
  });

  it("falls back to a zero size without a container", () => {
    const ref = { current: null };
    const { result } = renderHook(() => useViewport(ref, []));
    expect(result.current.size()).toEqual({ width: 0, height: 0 });
    act(() => result.current.zoomBy(2));
    expect(result.current.view.z).toBeGreaterThan(0);
  });

  it("zooms around the pointer on wheel events", () => {
    const element = makeContainer();
    const ref = { current: element } as React.RefObject<HTMLDivElement | null>;
    const { result } = renderHook(() => useViewport(ref, []));
    const before = result.current.view.z;

    act(() => {
      element.dispatchEvent(
        new WheelEvent("wheel", { deltaY: -240, clientX: 100, clientY: 100, bubbles: true }),
      );
    });
    expect(result.current.view.z).not.toBe(before);

    act(() => {
      element.dispatchEvent(
        new WheelEvent("wheel", { deltaY: 3, deltaMode: 1, clientX: 10, clientY: 10 }),
      );
    });
    expect(result.current.view.z).toBeGreaterThan(0);
    element.remove();
  });

  it("computes world-space deltas with the current zoom", () => {
    expect(worldDelta({ x: 0, y: 0, z: 2 }, 10, 20)).toEqual({ x: 5, y: 10 });
    expect(worldDelta({ x: 0, y: 0, z: 0 }, 10, 20)).toEqual({ x: 1000, y: 2000 });
  });
});
