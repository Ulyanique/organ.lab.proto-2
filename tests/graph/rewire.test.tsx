import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { connect, createNode, rewire } from "../../src/graph/mutations";
import type { Graph, PortRef } from "../../src/graph/types";
import { usePatchHistory } from "../../src/ui/hooks/usePatchHistory";

const out = (node: string): PortRef => ({ node, port: 0, dir: "out" });
const input = (node: string): PortRef => ({ node, port: 0, dir: "in" });
function fixture() {
  const graph: Graph = {
    nodes: [
      createNode("filter", 0, 0, {}, "source"),
      createNode("filter", 0, 0, {}, "other"),
      createNode("output", 0, 0, {}, "first"),
      createNode("output", 0, 0, {}, "second"),
      createNode("harmony", 0, 0, {}, "wrong"),
    ],
    edges: [],
  };
  return connect(graph, out("source"), input("first"));
}

describe("atomic cable rewiring", () => {
  it("moves a cable to a multi-use input and leaves the original graph untouched", () => {
    const graph = connect(fixture(), out("other"), input("second"));
    const edge = graph.edges.find((item) => item.to === "first")!;
    const next = rewire(graph, edge.id, input("second"));
    expect(graph.edges).toHaveLength(2);
    expect(next.edges).toHaveLength(2);
    expect(next.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "source", to: "second" }),
        expect.objectContaining({ from: "other", to: "second" }),
      ]),
    );
  });

  it("replaces an existing feed on a single-use input", () => {
    const graph: Graph = {
      nodes: [
        createNode("clock", 0, 0, {}, "clock1"),
        createNode("clock", 0, 0, {}, "clock2"),
        createNode("harmony", 0, 0, {}, "first"),
        createNode("harmony", 0, 0, {}, "second"),
      ],
      edges: [],
    };
    const connected = connect(
      connect(graph, out("clock1"), input("first")),
      out("clock2"),
      input("second"),
    );
    const id = connected.edges.find((edge) => edge.to === "first")!.id;
    const next = rewire(connected, id, input("second"));
    expect(next.edges).toHaveLength(1);
    expect(next.edges[0]).toMatchObject({ from: "clock1", to: "second" });
  });

  it("keeps the original when the target is unchanged, invalid, cyclic or missing", () => {
    const graph = fixture();
    const id = graph.edges[0].id;
    expect(rewire(graph, id, input("first"))).toBe(graph);
    expect(rewire(graph, id, input("wrong"))).toBe(graph);
    expect(rewire(graph, id, out("other"))).toBe(graph);
    expect(rewire(graph, id, input("source"))).toBe(graph);
    expect(rewire(graph, "missing", input("second"))).toBe(graph);
    const cycleGraph = connect(graph, out("other"), input("source"));
    expect(rewire(cycleGraph, id, input("other"))).toBe(cycleGraph);
    const duplicateGraph = connect(graph, out("source"), input("second"));
    expect(rewire(duplicateGraph, id, input("second"))).toBe(duplicateGraph);
  });

  it("undoes and redoes a move as one history step", () => {
    const graph = fixture();
    const { result } = renderHook(() => usePatchHistory(graph));
    act(() =>
      result.current.dispatch({ type: "edge/rewire", id: graph.edges[0].id, to: input("second") }),
    );
    expect(result.current.graph.edges[0].to).toBe("second");
    act(() => result.current.undo());
    expect(result.current.graph).toBe(graph);
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redo());
    expect(result.current.graph.edges[0].to).toBe("second");
  });
});
