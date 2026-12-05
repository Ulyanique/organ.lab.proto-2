/**
 * Copy / paste for a sub-graph (selection).
 *
 * Pure: no clipboard, no DOM, no React. The browser boundary lives in
 * `src/app/patchTransfer.ts`; this module only knows how to *describe* a
 * selection, serialise that description and weave it back into a graph with
 * fresh ids.
 *
 * Paste is deliberately all-or-nothing: a payload that fails validation is
 * rejected wholesale instead of producing a half-applied patch (LABS
 * interoperability rule — unknown *required* structure is refused, never
 * partially applied).
 */
import { z } from "zod";
import { newId } from "../core/id";
import { snapValue } from "../core/math";
import { edgeSchema, nodeSchema } from "../core/schema";
import type { Edge, Graph, NodeData } from "./types";

/** Marker so a pasted text block can be told apart from anything else. */
export const CLIPBOARD_FORMAT = "labs.patch/1#selection";

/** Grid step used when pasting, mirroring the canvas snapping step. */
export const PASTE_STEP = 8;

/** Default displacement when pasting, in world px (a multiple of `PASTE_STEP`). */
export const PASTE_OFFSET = 24;

export interface SelectionPayload {
  nodes: readonly NodeData[];
  edges: readonly Edge[];
}

const payloadSchema = z.object({
  format: z.literal(CLIPBOARD_FORMAT),
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
});

/**
 * Snapshot the selected nodes plus every cable whose *both* ends are selected.
 * Cables leaving the selection are dropped: their other end is not coming along.
 * Returns `null` when nothing is selected.
 */
export function copySelection(graph: Graph, ids: readonly string[]): SelectionPayload | null {
  const wanted = new Set(ids);
  const nodes = graph.nodes.filter((node) => wanted.has(node.id));
  if (nodes.length === 0) return null;
  const inside = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter((edge) => inside.has(edge.from) && inside.has(edge.to));
  return { nodes, edges };
}

/** Serialise a payload for the system clipboard (compact: no pretty printing). */
export function selectionToJson(payload: SelectionPayload): string {
  return JSON.stringify({
    format: CLIPBOARD_FORMAT,
    nodes: payload.nodes,
    edges: payload.edges,
  });
}

/** Parse clipboard text. Anything unrecognised — including a foreign version — is `null`. */
export function parseSelection(raw: unknown): SelectionPayload | null {
  if (typeof raw !== "string") return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) return null;
  const nodes = parsed.data.nodes as NodeData[];
  const alive = new Set(nodes.map((node) => node.id));
  // Only keep cables whose ends survived validation.
  const edges = (parsed.data.edges as Edge[]).filter(
    (edge) => alive.has(edge.from) && alive.has(edge.to),
  );
  return { nodes, edges };
}

/** Move a payload by a world-space delta (used for "paste onto the grid" and duplicates). */
export function offsetPayload(
  payload: SelectionPayload,
  dx: number,
  dy: number,
  step = PASTE_STEP,
): SelectionPayload {
  const [anchor] = payload.nodes;
  if (!anchor) return payload;
  // Snap the *anchor* node, then move the whole block by the same integer delta.
  // Snapping each node on its own would quietly pull a group apart when its
  // members sit on different grid phases.
  const shiftX = snapValue(anchor.x + dx, step) - anchor.x;
  const shiftY = snapValue(anchor.y + dy, step) - anchor.y;
  return {
    nodes: payload.nodes.map((node) => ({ ...node, x: node.x + shiftX, y: node.y + shiftY })),
    edges: payload.edges,
  };
}

/** Structural copy of a params record (arrays cloned, numbers are primitives). */
function copyParams(params: NodeData["params"]): NodeData["params"] {
  const copy: NodeData["params"] = {};
  for (const [key, value] of Object.entries(params)) {
    copy[key] = Array.isArray(value) ? [...value] : value;
  }
  return copy;
}

export interface PasteResult {
  graph: Graph;
  /** Ids of the inserted nodes, in payload order — becomes the new selection. */
  ids: string[];
}

/**
 * Insert a payload into a graph with brand-new node ids, so pasting next to the
 * originals never collides. Parameters are copied by value; unknown node types
 * cannot reach here (the schema rejects them at parse time).
 */
export function pasteSelection(
  graph: Graph,
  payload: SelectionPayload,
  options: { dx?: number; dy?: number; step?: number; nextId?: () => string } = {},
): PasteResult {
  if (payload.nodes.length === 0) return { graph, ids: [] };
  const nextId = options.nextId ?? newId;
  const placed = offsetPayload(
    payload,
    options.dx ?? PASTE_OFFSET,
    options.dy ?? PASTE_OFFSET,
    options.step,
  );

  const idMap = new Map<string, string>();
  const nodes = placed.nodes.map((node) => {
    const id = nextId();
    idMap.set(node.id, id);
    // `params` holds number arrays; copy them so the pasted node never aliases
    // the source node's buffers.
    return { ...node, id, params: copyParams(node.params) };
  });

  const edges = placed.edges.flatMap((edge) => {
    const from = idMap.get(edge.from);
    const to = idMap.get(edge.to);
    if (!from || !to) return [];
    return [{ ...edge, id: nextId(), from, to }];
  });

  return {
    graph: { nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...edges] },
    ids: nodes.map((node) => node.id),
  };
}
