/**
 * Graph mutations.
 *
 * Every function is pure: it returns a *new* graph and never mutates its
 * argument. Structural sharing is used for untouched nodes/edges so React's
 * referential-equality checks and `memo` stay effective.
 */
import { newId } from "../core/id";
import { SPECS, defaultParams } from "./spec";
import type { NodeType } from "../core/schema";
import type { Params } from "./specTypes";
import type { Edge, Graph, NodeData, PortRef } from "./types";
import { checkConnection, edgesInto, nodeById } from "./queries";

export function createNode(
  type: NodeType,
  x: number,
  y: number,
  params?: Params,
  id?: string,
): NodeData {
  return {
    id: id ?? newId(),
    type,
    x,
    y,
    params: { ...defaultParams(type), ...(params ?? {}) },
  };
}

export function addNode(graph: Graph, node: NodeData): Graph {
  return { ...graph, nodes: [...graph.nodes, node] };
}

export function removeNode(graph: Graph, id: string): Graph {
  return {
    nodes: graph.nodes.filter((n) => n.id !== id),
    edges: graph.edges.filter((e) => e.from !== id && e.to !== id),
  };
}

export function moveNode(graph: Graph, id: string, x: number, y: number): Graph {
  const node = nodeById(graph, id);
  if (!node || (node.x === x && node.y === y)) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
  };
}

/**
 * Move several nodes in one step. Used for multi-selection drags and keyboard
 * nudges so one gesture produces one undo entry.
 */
export function moveNodes(
  graph: Graph,
  moves: readonly { id: string; x: number; y: number }[],
): Graph {
  if (moves.length === 0) return graph;
  const targets = new Map(moves.map((move) => [move.id, move]));
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const move = targets.get(node.id);
    if (!move || (node.x === move.x && node.y === move.y)) return node;
    changed = true;
    return { ...node, x: move.x, y: move.y };
  });
  return changed ? { ...graph, nodes } : graph;
}

/** Remove several nodes and every cable touching them, in one step. */
export function removeNodes(graph: Graph, ids: readonly string[]): Graph {
  if (ids.length === 0) return graph;
  const doomed = new Set(ids);
  const nodes = graph.nodes.filter((node) => !doomed.has(node.id));
  if (nodes.length === graph.nodes.length) return graph;
  return {
    nodes,
    edges: graph.edges.filter((edge) => !doomed.has(edge.from) && !doomed.has(edge.to)),
  };
}

export function patchParams(graph: Graph, id: string, patch: Params): Graph {
  const node = nodeById(graph, id);
  if (!node) return graph;
  const changed = Object.entries(patch).some(([key, value]) => {
    const previous = node.params[key];
    if (Array.isArray(value) && Array.isArray(previous)) {
      return (
        value.length !== previous.length ||
        value.some((item, index) => !Object.is(item, previous[index]))
      );
    }
    return !Object.is(value, previous);
  });
  if (!changed) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)),
  };
}

/**
 * Connect two ports, dropping existing feeds when the input is single-use.
 * Returns the graph unchanged when the connection is invalid.
 */
export function connect(graph: Graph, a: PortRef, b: PortRef): Graph {
  if (!checkConnection(graph, a, b).ok) return graph;
  const out = a.dir === "out" ? a : b;
  const inn = a.dir === "out" ? b : a;
  const targetSpec = SPECS[nodeById(graph, inn.node)!.type].inputs[inn.port];
  let edges = graph.edges;
  if (!targetSpec.multi) {
    edges = edges.filter((e) => !(e.to === inn.node && e.toPort === inn.port));
  }
  const edge: Edge = {
    id: newId(),
    from: out.node,
    fromPort: out.port,
    to: inn.node,
    toPort: inn.port,
  };
  return { ...graph, edges: [...edges, edge] };
}

/** Move an existing cable atomically; invalid targets leave the original intact. */
export function rewire(graph: Graph, edgeId: string, target: PortRef): Graph {
  const edge = graph.edges.find((candidate) => candidate.id === edgeId);
  if (!edge || target.dir !== "in") return graph;
  if (target.node === edge.to && target.port === edge.toPort) return graph;
  const without = disconnect(graph, edgeId);
  const next = connect(without, { node: edge.from, port: edge.fromPort, dir: "out" }, target);
  return next === without ? graph : next;
}

export function disconnect(graph: Graph, edgeId: string): Graph {
  if (!graph.edges.some((e) => e.id === edgeId)) return graph;
  return { ...graph, edges: graph.edges.filter((e) => e.id !== edgeId) };
}

/** Detach every cable arriving at an input port. Returns a no-op graph if none. */
export function disconnectInput(graph: Graph, node: string, port: number): Graph {
  const incoming = edgesInto(graph, node, port);
  if (incoming.length === 0) return graph;
  const ids = new Set(incoming.map((e) => e.id));
  return { ...graph, edges: graph.edges.filter((e) => !ids.has(e.id)) };
}
