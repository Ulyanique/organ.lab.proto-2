/** Read-only helpers over a {@link Graph}. Every function here is pure. */
import { SPECS } from "./spec";
import type { PortSpec } from "./specTypes";
import type { Edge, Graph, NodeData, PortRef } from "./types";

export const nodeById = (graph: Graph, id: string): NodeData | undefined =>
  graph.nodes.find((n) => n.id === id);

export function portSpec(graph: Graph, ref: PortRef): PortSpec | null {
  const node = nodeById(graph, ref.node);
  if (!node) return null;
  const spec = SPECS[node.type];
  const ports = ref.dir === "out" ? spec.outputs : spec.inputs;
  return ports[ref.port] ?? null;
}

export function edgeType(graph: Graph, edge: Edge): PortSpec["type"] | undefined {
  return portSpec(graph, { node: edge.from, port: edge.fromPort, dir: "out" })?.type;
}

/** Edges landing on a given input port. */
export function edgesInto(graph: Graph, node: string, port: number): Edge[] {
  return graph.edges.filter((e) => e.to === node && e.toPort === port);
}

/** Is any output of `from` able to reach `target` by following edges forward? */
export function reaches(graph: Graph, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of graph.edges) if (edge.from === current) stack.push(edge.to);
  }
  return false;
}

export interface ConnectionCheck {
  ok: boolean;
  reason?: "same-direction" | "self" | "missing-port" | "type-mismatch" | "duplicate" | "cycle";
}

/**
 * Validate a prospective connection and explain *why* it is rejected.
 * The UI uses the reason for hints; the store only needs `ok`.
 */
export function checkConnection(graph: Graph, a: PortRef, b: PortRef): ConnectionCheck {
  if (a.dir === b.dir) return { ok: false, reason: "same-direction" };
  if (a.node === b.node) return { ok: false, reason: "self" };
  const out = a.dir === "out" ? a : b;
  const inn = a.dir === "out" ? b : a;
  const source = portSpec(graph, out);
  const target = portSpec(graph, inn);
  if (!source || !target) return { ok: false, reason: "missing-port" };
  if (source.type !== target.type) return { ok: false, reason: "type-mismatch" };
  const duplicate = graph.edges.some(
    (e) =>
      e.from === out.node && e.fromPort === out.port && e.to === inn.node && e.toPort === inn.port,
  );
  if (duplicate) return { ok: false, reason: "duplicate" };
  if (reaches(graph, inn.node, out.node)) return { ok: false, reason: "cycle" };
  return { ok: true };
}
