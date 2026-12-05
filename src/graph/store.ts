import { SPECS, defaultParams, type NodeType, type Params } from "./spec";
import type { Edge, Graph, NodeData } from "./types";

export const uid = () => Math.random().toString(36).slice(2, 9);

export interface PortRef {
  node: string;
  port: number;
  dir: "in" | "out";
}

export function createNode(type: NodeType, x: number, y: number, params?: Params, id?: string): NodeData {
  return { id: id ?? uid(), type, x, y, params: { ...defaultParams(type), ...(params ?? {}) } };
}

export function addNode(g: Graph, node: NodeData): Graph {
  return { ...g, nodes: [...g.nodes, node] };
}

export function removeNode(g: Graph, id: string): Graph {
  return {
    nodes: g.nodes.filter((n) => n.id !== id),
    edges: g.edges.filter((e) => e.from !== id && e.to !== id),
  };
}

export function moveNode(g: Graph, id: string, x: number, y: number): Graph {
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) };
}

export function patchParams(g: Graph, id: string, patch: Params): Graph {
  return {
    ...g,
    nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...patch } } : n)),
  };
}

function typeOf(g: Graph, ref: PortRef) {
  const node = g.nodes.find((n) => n.id === ref.node);
  if (!node) return null;
  const spec = SPECS[node.type];
  const port = ref.dir === "out" ? spec.outputs[ref.port] : spec.inputs[ref.port];
  return port ?? null;
}

function reaches(g: Graph, start: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === target) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of g.edges) if (e.from === cur) stack.push(e.to);
  }
  return false;
}

export function canConnect(g: Graph, a: PortRef, b: PortRef): boolean {
  if (a.dir === b.dir || a.node === b.node) return false;
  const out = a.dir === "out" ? a : b;
  const inn = a.dir === "out" ? b : a;
  const to = typeOf(g, out);
  const ti = typeOf(g, inn);
  if (!to || !ti || to.type !== ti.type) return false;
  if (g.edges.some((e) => e.from === out.node && e.fromPort === out.port && e.to === inn.node && e.toPort === inn.port)) {
    return false;
  }
  if (reaches(g, inn.node, out.node)) return false;
  return true;
}

export function connect(g: Graph, a: PortRef, b: PortRef): Graph {
  if (!canConnect(g, a, b)) return g;
  const out = a.dir === "out" ? a : b;
  const inn = a.dir === "out" ? b : a;
  const spec = typeOf(g, inn)!;
  let edges = g.edges;
  if (!spec.multi) edges = edges.filter((e) => !(e.to === inn.node && e.toPort === inn.port));
  const edge: Edge = { id: uid(), from: out.node, fromPort: out.port, to: inn.node, toPort: inn.port };
  return { ...g, edges: [...edges, edge] };
}

export function disconnect(g: Graph, edgeId: string): Graph {
  return { ...g, edges: g.edges.filter((e) => e.id !== edgeId) };
}

/** Проверка и восстановление графа из localStorage */
export function sanitize(raw: unknown): Graph | null {
  try {
    const r = raw as { nodes?: unknown; edges?: unknown };
    if (!r || !Array.isArray(r.nodes) || !Array.isArray(r.edges)) return null;
    const nodes: NodeData[] = [];
    for (const n of r.nodes as NodeData[]) {
      if (!n || !SPECS[n.type] || typeof n.id !== "string") continue;
      if (typeof n.x !== "number" || typeof n.y !== "number") continue;
      const base = defaultParams(n.type);
      const params: Params = { ...base };
      for (const p of SPECS[n.type].params) {
        const v = n.params?.[p.key];
        if (p.kind === "bars") {
          if (Array.isArray(v) && v.length === 9 && v.every((x) => typeof x === "number")) params[p.key] = v;
        } else if (typeof v === "number" && isFinite(v)) {
          params[p.key] = v;
        }
      }
      nodes.push({ id: n.id, type: n.type, x: n.x, y: n.y, params });
    }
    if (nodes.length === 0) return null;
    let g: Graph = { nodes, edges: [] };
    for (const e of r.edges as Edge[]) {
      if (!e || typeof e.id !== "string") continue;
      g = connectExact(g, e);
    }
    return g;
  } catch {
    return null;
  }
}

function connectExact(g: Graph, e: Edge): Graph {
  const a: PortRef = { node: e.from, port: e.fromPort, dir: "out" };
  const b: PortRef = { node: e.to, port: e.toPort, dir: "in" };
  if (!canConnect(g, a, b)) return g;
  return { ...g, edges: [...g.edges, { ...e }] };
}
