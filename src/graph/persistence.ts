/**
 * Patch serialisation and validation.
 *
 * Boundaries are validated with zod so that malformed localStorage data,
 * shared links or imported files can never corrupt the store or the engine.
 */
import { graphSchema, patchDocumentSchema, type PatchDocument } from "../core/schema";
import { checkConnection } from "./queries";
import type { Graph, NodeData, PortRef } from "./types";
import { defaultParams, SPECS } from "./spec";
import { CURRENT_DOCUMENT_VERSION, migrateDocument } from "./migrations";
import type { NodeType } from "../core/schema";
import type { Params } from "./specTypes";

/**
 * Schema version of the persisted patch document.
 *
 * Kept in step with `CURRENT_DOCUMENT_VERSION` in `./migrations` — the migration
 * chain is the mechanism that makes bumping this safe.
 */
export const PATCH_DOC_VERSION = CURRENT_DOCUMENT_VERSION;

export const CURRENT_STORAGE_KEY = "organum-infinitum:v2";
export const LEGACY_STORAGE_KEY = "organum-infinitum:v1";

/** Coerce unknown parameter data into the shape a node type expects. */
function coerceParams(type: NodeType, raw: unknown): Params {
  const base = defaultParams(type);
  if (!raw || typeof raw !== "object") return base;
  const source = raw as Record<string, unknown>;
  for (const param of SPECS[type].params) {
    const value = source[param.key];
    if (param.kind === "bars") {
      if (
        Array.isArray(value) &&
        value.length === param.def.length &&
        value.every((v) => typeof v === "number" && Number.isFinite(v))
      ) {
        base[param.key] = (value as number[]).map((v) => Math.max(0, Math.min(8, v)));
      }
    } else if (typeof value === "number" && Number.isFinite(value)) {
      base[param.key] = value;
    }
  }
  return base;
}

/**
 * Parse an arbitrary value into a clean graph.
 * Invalid nodes are dropped, edges are re-validated against the rebuilt graph.
 * Returns `null` when nothing usable remains.
 */
export function parseGraph(raw: unknown): Graph | null {
  const input = raw as { nodes?: unknown; edges?: unknown } | null;
  if (!input || !Array.isArray(input.nodes) || !Array.isArray(input.edges)) return null;

  const nodes: NodeData[] = [];
  const seen = new Set<string>();
  for (const candidate of input.nodes as unknown[]) {
    // Validate the envelope first, then coerce params (unknown values are
    // tolerated and replaced by defaults rather than dropping the whole node).
    const envelope = candidate as Partial<NodeData> | null;
    if (!envelope || typeof envelope !== "object") continue;
    const parsed = graphSchema.shape.nodes.element.omit({ params: true }).safeParse(envelope);
    if (!parsed.success) continue;
    const node = parsed.data;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    nodes.push({
      id: node.id,
      type: node.type,
      x: node.x,
      y: node.y,
      params: coerceParams(node.type, envelope.params),
    });
  }
  if (nodes.length === 0) return null;

  let graph: Graph = { nodes, edges: [] };
  for (const candidate of input.edges as unknown[]) {
    const parsed = graphSchema.shape.edges.element.safeParse(candidate);
    if (!parsed.success) continue;
    const edge = parsed.data;
    const from: PortRef = { node: edge.from, port: edge.fromPort, dir: "out" };
    const to: PortRef = { node: edge.to, port: edge.toPort, dir: "in" };
    if (!checkConnection(graph, from, to).ok) continue;
    graph = { ...graph, edges: [...graph.edges, edge] };
  }
  return graph;
}

/** Serialise a graph into the versioned patch document. */
export function toDocument(graph: Graph): PatchDocument {
  return { version: PATCH_DOC_VERSION, graph };
}

/**
 * Parse a versioned patch document (or a bare graph for legacy payloads).
 *
 * Order matters: migrate first (so an older envelope is reshaped *before*
 * validation), then validate, then sanitise the graph. Migrating after validation
 * would reject exactly the documents the migration exists to rescue.
 */
export function parseDocument(raw: unknown): Graph | null {
  const migrated = migrateDocument(raw);
  if (!migrated.ok) return null;
  const document = migrated.document;

  const doc = patchDocumentSchema.safeParse(document);
  if (doc.success) return parseGraph(doc.data.graph);
  // A document whose `version` survived migration but whose shape did not is
  // still worth trying as a bare graph (legacy payloads stored just `{nodes, edges}`).
  return parseGraph(document.nodes !== undefined ? document : document.graph);
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Read the saved patch from storage, falling back to the legacy key. */
export function loadFromStorage(storage: KeyValueStorage, fallback: () => Graph): Graph {
  for (const key of [CURRENT_STORAGE_KEY, LEGACY_STORAGE_KEY]) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const graph = parseDocument(JSON.parse(raw));
      if (graph) return graph;
    } catch {
      /* corrupt entry — try the next key */
    }
  }
  return fallback();
}

export function saveToStorage(storage: KeyValueStorage, graph: Graph): boolean {
  try {
    storage.setItem(CURRENT_STORAGE_KEY, JSON.stringify(toDocument(graph)));
    return true;
  } catch {
    return false;
  }
}
