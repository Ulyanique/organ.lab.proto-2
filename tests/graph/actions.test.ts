import { describe, expect, it } from "vitest";
import { patchReducer } from "../../src/graph/actions";
import { buildDefaultGraph } from "../../src/graph/presets";
import type { Graph } from "../../src/graph/types";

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
});
