import { beforeEach, describe, expect, it } from "vitest";
import {
  addNode,
  connect,
  createNode,
  disconnect,
  disconnectInput,
  moveNode,
  moveNodes,
  patchParams,
  removeNode,
  removeNodes,
} from "../../src/graph/mutations";
import { checkConnection, edgesInto, nodeById, reaches } from "../../src/graph/queries";
import { buildDefaultGraph } from "../../src/graph/presets";
import type { Graph, PortRef } from "../../src/graph/types";

const out = (node: string, port = 0): PortRef => ({ node, port, dir: "out" });
const into = (node: string, port = 0): PortRef => ({ node, port, dir: "in" });

function fixture(): Graph {
  let graph: Graph = { nodes: [], edges: [] };
  graph = addNode(graph, createNode("clock", 0, 0, {}, "clock"));
  graph = addNode(graph, createNode("harmony", 200, 0, {}, "harmony"));
  graph = addNode(graph, createNode("organ", 400, 0, {}, "organ"));
  graph = addNode(graph, createNode("output", 600, 0, {}, "out"));
  return graph;
}

describe("createNode", () => {
  it("merges overrides onto defaults", () => {
    const node = createNode("clock", 1, 2, { bpm: 90 });
    expect(node.params.bpm).toBe(90);
    expect(node.id).toBeTruthy();
  });

  it("honours an explicit id", () => {
    expect(createNode("clock", 0, 0, {}, "abc").id).toBe("abc");
  });
});

describe("graph mutations", () => {
  let graph: Graph;
  beforeEach(() => {
    graph = fixture();
  });

  it("keeps mutations immutable", () => {
    const before = graph.nodes.length;
    const next = moveNode(graph, "clock", 10, 20);
    expect(graph.nodes.length).toBe(before);
    expect(nodeById(next, "clock")).toMatchObject({ x: 10, y: 20 });
    expect(nodeById(graph, "clock")).toMatchObject({ x: 0, y: 0 });
  });

  it("returns the same graph when nothing changes", () => {
    expect(moveNode(graph, "clock", 0, 0)).toBe(graph);
    expect(moveNode(graph, "missing", 1, 1)).toBe(graph);
    expect(patchParams(graph, "missing", {})).toBe(graph);
    expect(disconnect(graph, "nope")).toBe(graph);
  });

  it("removes a node together with its edges", () => {
    graph = connect(graph, out("clock"), into("harmony"));
    const next = removeNode(graph, "clock");
    expect(next.nodes).toHaveLength(3);
    expect(next.edges).toHaveLength(0);
  });

  it("does not record unchanged numeric or array parameters", () => {
    const organ = nodeById(graph, "organ")!;
    expect(patchParams(graph, "organ", { polyphony: organ.params.polyphony })).toBe(graph);
    expect(patchParams(graph, "organ", { bars: [...(organ.params.bars as number[])] })).toBe(graph);
  });

  it("patches params shallowly", () => {
    const next = patchParams(graph, "clock", { bpm: 100 });
    expect(nodeById(next, "clock")!.params.bpm).toBe(100);
  });

  it("connects matching port types", () => {
    const next = connect(graph, out("clock"), into("harmony"));
    expect(next.edges).toHaveLength(1);
    expect(edgesInto(next, "harmony", 0)).toHaveLength(1);
  });

  it("rejects mismatched port types", () => {
    expect(connect(graph, out("clock"), into("organ")).edges).toHaveLength(0);
  });

  it("rejects self connections and same-direction pairs", () => {
    expect(connect(graph, out("clock"), into("clock")).edges).toHaveLength(0);
    expect(connect(graph, out("clock"), out("harmony")).edges).toHaveLength(0);
  });

  it("replaces single-use inputs but allows multi inputs", () => {
    graph = addNode(fixture(), createNode("key", 0, 200, {}, "key"));
    graph = connect(graph, out("harmony"), { node: "organ", port: 0, dir: "in" });
    // organ note input is multi: a second generator may join.
    graph = connect(
      graph,
      { node: "key", port: 0, dir: "out" },
      { node: "harmony", port: 1, dir: "in" },
    );
    expect(edgesInto(graph, "harmony", 1)).toHaveLength(1);
  });

  it("replaces an existing cable on a single-use input", () => {
    let g = fixture();
    g = addNode(g, createNode("key", 0, 200, {}, "key"));
    g = addNode(g, createNode("key", 0, 300, {}, "key2"));
    g = connect(g, { node: "key", port: 0, dir: "out" }, { node: "harmony", port: 1, dir: "in" });
    g = connect(g, { node: "key2", port: 0, dir: "out" }, { node: "harmony", port: 1, dir: "in" });
    const incoming = edgesInto(g, "harmony", 1);
    expect(incoming).toHaveLength(1);
    expect(incoming[0].from).toBe("key2");
  });

  it("disconnects by edge id and by input port", () => {
    const connected = connect(graph, out("clock"), into("harmony"));
    const edgeId = connected.edges[0].id;
    expect(disconnect(connected, edgeId).edges).toHaveLength(0);
    expect(disconnectInput(connected, "harmony", 0).edges).toHaveLength(0);
    expect(disconnectInput(connected, "harmony", 1)).toBe(connected);
  });
});

describe("queries", () => {
  it("detects reachability", () => {
    let graph = fixture();
    graph = connect(graph, out("clock"), into("harmony"));
    expect(reaches(graph, "clock", "harmony")).toBe(true);
    expect(reaches(graph, "harmony", "clock")).toBe(false);
  });

  it("explains why a connection is rejected", () => {
    const graph = fixture();
    expect(checkConnection(graph, out("clock"), into("organ")).reason).toBe("type-mismatch");
    expect(checkConnection(graph, out("clock"), out("harmony")).reason).toBe("same-direction");
    expect(checkConnection(graph, out("clock"), into("clock")).reason).toBe("self");
    expect(checkConnection(graph, out("missing"), into("harmony")).reason).toBe("missing-port");
    expect(checkConnection(graph, out("clock"), into("harmony"))).toEqual({ ok: true });
  });

  it("rejects connections that would form a cycle", () => {
    // Two harmony nodes: A.ctx → B.ctx is legal, so B.ctx → A.ctx must close a loop.
    let graph: Graph = { nodes: [], edges: [] };
    graph = addNode(graph, createNode("harmony", 0, 0, {}, "a"));
    graph = addNode(graph, createNode("harmony", 300, 0, {}, "b"));
    graph = connect(graph, out("a"), into("b", 1));
    expect(graph.edges).toHaveLength(1);
    expect(checkConnection(graph, out("b"), into("a", 1)).reason).toBe("cycle");
  });

  it("reports duplicate edges", () => {
    let graph = fixture();
    graph = connect(graph, out("clock"), into("harmony"));
    expect(checkConnection(graph, out("clock"), into("harmony")).reason).toBe("duplicate");
  });
});

describe("moveNodes / removeNodes", () => {
  const base = buildDefaultGraph();

  it("moves several nodes in one step", () => {
    const moves = base.nodes.slice(0, 2).map((node) => ({ id: node.id, x: 10, y: 20 }));
    const next = moveNodes(base, moves);
    for (const move of moves) {
      const node = next.nodes.find((n) => n.id === move.id);
      expect(node).toMatchObject({ x: 10, y: 20 });
    }
    expect(next.nodes.length).toBe(base.nodes.length);
  });

  it("returns the same graph when nothing would move", () => {
    expect(moveNodes(base, [])).toBe(base);
    const untouched = base.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y }));
    expect(moveNodes(base, untouched)).toBe(base);
    expect(moveNodes(base, [{ id: "ghost", x: 1, y: 1 }])).toBe(base);
  });

  it("removes several nodes and every touching cable", () => {
    const victims = base.nodes.slice(0, 2).map((node) => node.id);
    const next = removeNodes(base, victims);
    expect(next.nodes.some((n) => victims.includes(n.id))).toBe(false);
    expect(next.edges.every((e) => !victims.includes(e.from) && !victims.includes(e.to))).toBe(
      true,
    );
    expect(next.nodes.length).toBe(base.nodes.length - victims.length);
  });

  it("is a no-op for empty or unknown ids", () => {
    expect(removeNodes(base, [])).toBe(base);
    expect(removeNodes(base, ["ghost"])).toBe(base);
  });
});
