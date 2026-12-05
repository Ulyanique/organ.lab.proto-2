import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePatchHistory } from "../../src/ui/hooks/usePatchHistory";
import { useEngineStatus } from "../../src/ui/hooks/useEngineStatus";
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
    const status: EngineStatus = { running: true, elapsed: 12.9, key: "D", chord: "Dm", voices: 1 };
    const source = { running: true, status: () => ({ ...status }) };
    const { result } = renderHook(() => useEngineStatus(source, 100));
    act(() => {
      vi.advanceTimersByTime(110);
    });
    expect(result.current.elapsed).toBe(12);
    expect(result.current.chord).toBe("Dm");
    vi.useRealTimers();
  });

  it("keeps the previous object when nothing changed", () => {
    vi.useFakeTimers();
    const source = {
      running: false,
      status: () => ({ running: false, elapsed: 0, key: "—", chord: "—", voices: 0 }),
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
