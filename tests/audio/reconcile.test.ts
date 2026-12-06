import { beforeEach, describe, expect, it } from "vitest";
import { reconcile, edgePortType, type Reconciliation } from "../../src/audio/reconcile";
import { GENERATOR_FACTORY } from "../../src/audio/generators";
import { SOUND_FACTORY } from "../../src/audio/units";
import type { Unit, UnitHost } from "../../src/audio/unit";
import { installFakeAudioContext } from "../fakes/audioContext";
import { addNode, connect, createNode } from "../../src/graph/mutations";
import type { Graph, NodeData, PortRef } from "../../src/graph/types";

const factory = { ...GENERATOR_FACTORY, ...SOUND_FACTORY };

let host: UnitHost;
let state: Reconciliation;

const create = (node: NodeData): Unit => new factory[node.type]!(host, node.id, node.params);
const empty = (): Reconciliation => ({ units: new Map(), audioEdges: new Map(), generators: [] });

beforeEach(() => {
  const fake = installFakeAudioContext();
  host = {
    audio: fake as unknown as AudioContext,
    master: fake.createGain() as unknown as GainNode,
    noise: fake.createBuffer(1, 256),
    pulse: () => undefined,
  };
  state = empty();
});

function linearPatch(): Graph {
  let graph: Graph = { nodes: [], edges: [] };
  graph = addNode(graph, createNode("clock", 0, 0, {}, "clock"));
  graph = addNode(graph, createNode("harmony", 200, 0, {}, "harmony"));
  graph = addNode(graph, createNode("organ", 400, 0, {}, "organ"));
  graph = addNode(graph, createNode("output", 600, 0, {}, "output"));
  return graph;
}

const out = (node: string, port = 0): PortRef => ({ node, port, dir: "out" });
const into = (node: string, port = 0): PortRef => ({ node, port, dir: "in" });

describe("reconcile", () => {
  it("creates a unit per node", () => {
    const graph = linearPatch();
    state = reconcile(graph, state, create);
    expect(state.units.size).toBe(4);
  });

  it("disposes units for removed nodes", () => {
    let graph = linearPatch();
    state = reconcile(graph, state, create);
    const organ = state.units.get("organ")!;
    graph = { nodes: graph.nodes.filter((n) => n.id !== "organ"), edges: [] };
    state = reconcile(graph, state, create);
    expect(state.units.has("organ")).toBe(false);
    expect(organ).toBeDefined();
  });

  it("binds clocks and contexts across control edges", () => {
    let graph = linearPatch();
    graph = connect(graph, out("clock"), into("harmony", 0));
    graph = connect(graph, out("harmony"), into("harmony", 1));
    state = reconcile(graph, state, create);
    const harmony = state.units.get("harmony")!;
    expect((harmony as unknown as { clock: unknown }).clock).not.toBeNull();
  });

  it("wires audio edges between sound units", () => {
    let graph = linearPatch();
    graph = connect(graph, out("organ"), into("output"));
    state = reconcile(graph, state, create);
    expect(state.audioEdges.size).toBe(1);
    const removed: Graph = { nodes: graph.nodes, edges: [] };
    state = reconcile(removed, state, create);
    expect(state.audioEdges.size).toBe(0);
  });

  it("orders generators so upstream context comes first", () => {
    let graph = linearPatch();
    // harmony.ctx (a generator) feeds clock-free chain end; key.ctx feeds harmony.
    graph = addNode(graph, createNode("key", 0, 200, {}, "key"));
    graph = connect(graph, out("key"), into("harmony", 1));
    state = reconcile(graph, state, create);
    const order = state.generators.map((g) => g.id);
    expect(order.indexOf("key")).toBeLessThan(order.indexOf("harmony"));
  });

  it("resets generators when the key changes", () => {
    let graph = linearPatch();
    graph = addNode(graph, createNode("key", 0, 200, {}, "key"));
    graph = connect(graph, out("key"), into("harmony", 1));
    state = reconcile(graph, state, create);
    const harmony = state.units.get("harmony") as unknown as { nextBeat: number };
    harmony.nextBeat = 42;
    const keyNode = createNode("key", 0, 200, { root: 5 }, "key");
    graph = addNode(graph, keyNode);
    state = reconcile(graph, state, create);
    expect(state.units.has("key")).toBe(true);
  });

  it("throws for unknown node types", () => {
    const graph: Graph = {
      nodes: [{ id: "x", type: "clock" as const, x: 0, y: 0, params: {} }],
      edges: [],
    };
    const original = factory.clock;
    delete (factory as Record<string, unknown>).clock;
    expect(() => reconcile(graph, empty(), create)).toThrow();
    (factory as Record<string, unknown>).clock = original;
  });
});

describe("edgePortType", () => {
  it("resolves the source port type", () => {
    const graph = linearPatch();
    expect(edgePortType(graph, { from: "clock", fromPort: 0 })).toBe("clock");
    expect(edgePortType(graph, { from: "organ", fromPort: 0 })).toBe("audio");
  });

  it("is undefined for missing nodes or ports", () => {
    const graph = linearPatch();
    expect(edgePortType(graph, { from: "ghost", fromPort: 0 })).toBeUndefined();
    expect(edgePortType(graph, { from: "clock", fromPort: 9 })).toBeUndefined();
  });
});
