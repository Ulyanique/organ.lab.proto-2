import { describe, expect, it } from "vitest";
import { patchReducer } from "../../src/graph/actions";
import { buildDefaultGraph } from "../../src/graph/presets";
import type { Graph, NodeData } from "../../src/graph/types";

describe("patchReducer", () => {
  const base = (): Graph => buildDefaultGraph();

  it("loads a graph verbatim", () => {
    const graph = base();
    expect(patchReducer({ nodes: [], edges: [] }, { type: "graph/load", graph })).toBe(graph);
  });

  it("adds a node at a point", () => {
    const next = patchReducer(base(), { type: "node/addAt", nodeType: "filter", x: 10, y: 20 });
    const added = next.nodes.at(-1)!;
    expect(added.type).toBe("filter");
    expect(added).toMatchObject({ x: 10, y: 20 });
  });

  it("applies param patches and moves", () => {
    let graph = base();
    graph = patchReducer(graph, { type: "node/params", id: "clock", patch: { bpm: 100 } });
    graph = patchReducer(graph, { type: "node/move", id: "clock", x: 5, y: 6 });
    const clock = graph.nodes.find((n) => n.id === "clock")!;
    expect(clock.params.bpm).toBe(100);
    expect(clock).toMatchObject({ x: 5, y: 6 });
  });

  it("connects and disconnects ports", () => {
    const graph = patchReducer(base(), {
      type: "edge/connect",
      from: { node: "clock", port: 0, dir: "out" },
      to: { node: "mel", port: 0, dir: "in" },
    });
    const added = graph.edges.filter((e) => e.to === "mel" && e.toPort === 0);
    expect(added).toHaveLength(1);
    const removed = patchReducer(graph, { type: "edge/disconnect", id: added[0].id });
    expect(removed.edges).toHaveLength(graph.edges.length - 1);
  });

  it("removes nodes and their edges", () => {
    const graph = patchReducer(base(), { type: "node/remove", id: "out" });
    expect(graph.nodes.some((n) => n.id === "out")).toBe(false);
    expect(graph.edges.some((e) => e.to === "out")).toBe(false);
  });

  it("adds a node from a NodeData payload", () => {
    const node: NodeData = {
      id: "new-filter",
      type: "filter",
      x: 100,
      y: 200,
      params: { cutoff: 1200, q: 2 },
    };
    const next = patchReducer(base(), { type: "node/add", node });
    const added = next.nodes.find((n) => n.id === "new-filter");
    expect(added).toMatchObject({ type: "filter", x: 100, y: 200 });
    expect(added?.params.cutoff).toBe(1200);
  });

  it("disconnects all cables into a port", () => {
    const graph = patchReducer(base(), {
      type: "edge/connect",
      from: { node: "clock", port: 0, dir: "out" },
      to: { node: "harm", port: 1, dir: "in" },
    });
    const edgesBefore = graph.edges.filter((e) => e.to === "harm" && e.toPort === 1);
    expect(edgesBefore).toHaveLength(1);

    const removed = patchReducer(graph, {
      type: "edge/disconnectInput",
      node: "harm",
      port: 1,
    });
    expect(removed.edges.filter((e) => e.to === "harm" && e.toPort === 1)).toHaveLength(0);
  });
});

describe("batch actions", () => {
  it("moves and removes several nodes through the reducer", () => {
    const graph = buildDefaultGraph();
    const [a, b] = graph.nodes;
    const moved = patchReducer(graph, {
      type: "node/moveMany",
      moves: [
        { id: a.id, x: a.x + 5, y: a.y + 5 },
        { id: b.id, x: b.x + 5, y: b.y + 5 },
      ],
    });
    expect(moved).not.toBe(graph);
    expect(moved.nodes.find((n) => n.id === a.id)).toMatchObject({ x: a.x + 5, y: a.y + 5 });

    const removed = patchReducer(moved, { type: "node/removeMany", ids: [a.id, b.id] });
    expect(removed.nodes.map((n) => n.id)).not.toContain(a.id);
    expect(removed.nodes.map((n) => n.id)).not.toContain(b.id);
  });
});
