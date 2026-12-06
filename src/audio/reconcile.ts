/**
 * Graph → audio runtime reconciliation.
 *
 * The patch graph is declarative. This module diffs it against the live unit
 * set and applies the minimum work: create/destroy units, rewire audio cables,
 * rebuild control bindings, then return generators in topological order.
 */
import type { ContextSource, NoteReceiver, BeatSource } from "./types";
import type { Unit } from "./unit";
import type { Graph } from "../graph/types";
import { SPECS } from "../graph/spec";
import { Generator } from "./generators/generator";
import { ClockUnit } from "./generators/clock";
import { KeyUnit } from "./generators/key";

export interface Reconciliation {
  units: Map<string, Unit>;
  audioEdges: Map<string, { from: Unit; to: Unit }>;
  generators: Generator[];
}

const isContextSource = (unit: Unit | undefined): unit is Unit & ContextSource =>
  !!unit && typeof (unit as unknown as ContextSource).getContext === "function";

const isNoteReceiver = (unit: Unit | undefined): unit is Unit & NoteReceiver =>
  !!unit && typeof (unit as unknown as NoteReceiver).noteOn === "function";

const isBeatSource = (unit: Unit | undefined): unit is Unit & BeatSource =>
  !!unit && typeof (unit as unknown as BeatSource).getTransport === "function";

/** Port type of an edge's source, resolved from the node catalogue. */
export function edgePortType(
  graph: Graph,
  edge: { from: string; fromPort: number },
): string | undefined {
  const node = graph.nodes.find((n) => n.id === edge.from);
  if (!node) return undefined;
  return SPECS[node.type].outputs[edge.fromPort]?.type;
}

/**
 * Apply `graph` to the live unit registry.
 * `create` is injected so the engine owns unit construction (and its deps).
 */
export function reconcile(
  graph: Graph,
  state: Reconciliation,
  create: (node: Graph["nodes"][number]) => Unit,
): Reconciliation {
  const { units, audioEdges } = state;
  const live = new Set(graph.nodes.map((n) => n.id));

  for (const [id, unit] of [...units]) {
    if (!live.has(id)) {
      unit.dispose();
      units.delete(id);
    }
  }

  for (const node of graph.nodes) {
    const unit = units.get(node.id);
    if (!unit) {
      units.set(node.id, create(node));
    } else if (unit.getParams() !== node.params) {
      const keyChanged =
        unit instanceof KeyUnit &&
        (unit.getParams().root !== node.params.root || unit.getParams().mode !== node.params.mode);
      unit.setParams(node.params);
      if (keyChanged) {
        for (const other of units.values()) if (other instanceof Generator) other.reset();
      }
    }
  }

  // Audio cables.
  const wantedAudio = new Map<string, (typeof graph.edges)[number]>();
  for (const edge of graph.edges) {
    if (edgePortType(graph, edge) === "audio") wantedAudio.set(edge.id, edge);
  }
  for (const [id, cable] of [...audioEdges]) {
    if (wantedAudio.has(id)) continue;
    try {
      if (cable.from.output && cable.to.input) cable.from.output.disconnect(cable.to.input);
    } catch {
      /* already disconnected */
    }
    audioEdges.delete(id);
  }
  for (const [id, edge] of wantedAudio) {
    if (audioEdges.has(id)) continue;
    const from = units.get(edge.from);
    const to = units.get(edge.to);
    if (from?.output && to?.input) {
      from.output.connect(to.input);
      audioEdges.set(id, { from, to });
    }
  }

  // Control bindings: clock, harmony context and note routing.
  for (const unit of units.values()) {
    if (unit instanceof Generator) {
      unit.clock = null;
      unit.contextSource = null;
      unit.sinks.length = 0;
    }
  }
  for (const edge of graph.edges) {
    const type = edgePortType(graph, edge);
    const from = units.get(edge.from);
    const to = units.get(edge.to);
    if (type === "clock" && to instanceof Generator && from instanceof ClockUnit) {
      to.clock = from;
    } else if (type === "ctx" && to instanceof Generator && isContextSource(from)) {
      to.contextSource = from;
    } else if (type === "note" && from instanceof Generator && isNoteReceiver(to)) {
      from.sinks.push(to);
    }
  }

  const generators = [...units.values()].filter((u): u is Generator => u instanceof Generator);
  const depth = (unit: Generator, seen = 0): number =>
    seen > 16
      ? seen
      : unit.contextSource instanceof Generator
        ? 1 + depth(unit.contextSource, seen + 1)
        : 0;
  generators.sort((a, b) => depth(a) - depth(b));

  return { units, audioEdges, generators };
}

export { isContextSource, isNoteReceiver, isBeatSource };
