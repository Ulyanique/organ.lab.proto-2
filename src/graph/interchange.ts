/**
 * Patch interchange — the LABS exchange envelope.
 *
 * Two projects (this one and `organ.lab.proto-1`) must be able to open each
 * other's patches without losing data, so the wire format is deliberately
 * explicit and versioned *separately* from the app version:
 *
 *   { format: "labs.patch/1", version: 1, app, savedAt, graph, view? }
 *
 * Everything here is pure: no DOM, no React, no storage. The callers
 * (`src/app/patchTransfer.ts`, UI) own the side effects (file download, URL,
 * clipboard), which keeps this module unit-testable and reusable.
 *
 * Unknown top-level keys are ignored and unknown node/edge shapes are dropped by
 * `parseDocument`, so a newer producer never hard-fails an older consumer.
 */
import { patchDocumentSchema } from "../core/schema";
import { LZ_PREFIX, compressText, decompressText } from "./lz";
import { PATCH_DOC_VERSION, parseDocument, parseGraph, toDocument } from "./persistence";
import type { Graph } from "./types";

/** Wire identifier of the exchange envelope. Distinct from the storage format. */
export const EXCHANGE_FORMAT = "labs.patch/1";
/** Version of the envelope itself; independent from `PATCH_DOC_VERSION`. */
export const EXCHANGE_VERSION = 1;
/** Producer tag written into the envelope. */
export const EXCHANGE_PRODUCER = "organum-infinitum";
/** MIME type used for exported files. */
export const PATCH_MIME = "application/json";
/** Canonical file extension for an exchanged patch. */
export const PATCH_EXTENSION = ".organum.json";
/** URL hash prefix used for share links. */
export const LINK_PREFIX = "#patch=";

export interface PatchView {
  x: number;
  y: number;
  z: number;
}

export interface ExchangeEnvelope {
  format: typeof EXCHANGE_FORMAT;
  version: typeof EXCHANGE_VERSION;
  /** Producer id, informational only — never used for validation branching. */
  app: string;
  /** ISO timestamp of the export, informational only. */
  savedAt: string;
  graph: Graph;
  view?: PatchView;
}

/** Compact stats used by the UI to report what an import actually did. */
export interface PatchStats {
  nodes: number;
  edges: number;
}

export interface ImportResult {
  graph: Graph;
  stats: PatchStats;
  /** True when the payload was a bare/legacy graph without the envelope. */
  legacy: boolean;
}

export type ImportErrorCode =
  "empty" | "not-json" | "not-a-patch" | "unknown-major" | "empty-graph";

export interface ImportFailure {
  ok: false;
  code: ImportErrorCode;
  message: string;
}

export type ImportOutcome = ({ ok: true } & ImportResult) | ImportFailure;

export function graphStats(graph: Graph): PatchStats {
  return { nodes: graph.nodes.length, edges: graph.edges.length };
}

/**
 * Wrap a graph into the exchange envelope.
 *
 * `savedAt` is injectable so tests (and future deterministic exports) can pin it.
 */
export function toEnvelope(
  graph: Graph,
  options: { view?: PatchView; savedAt?: string } = {},
): ExchangeEnvelope {
  const document = toDocument(graph);
  const envelope: ExchangeEnvelope = {
    format: EXCHANGE_FORMAT,
    version: EXCHANGE_VERSION,
    app: EXCHANGE_PRODUCER,
    savedAt: options.savedAt ?? new Date().toISOString(),
    graph: document.graph,
  };
  const view = options.view ?? document.view;
  if (view) envelope.view = { x: view.x, y: view.y, z: view.z };
  return envelope;
}

/** Serialise an envelope for a file download (pretty-printed, diff-friendly). */
export function envelopeToJson(envelope: ExchangeEnvelope): string {
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

function majorGlyph(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.trunc(value);
}

/**
 * Parse an arbitrary payload (file contents, URL hash, clipboard) into a graph.
 *
 * Accepts, in order of preference:
 * 1. the exchange envelope (`labs.patch/1`),
 * 2. a versioned storage document (`{ version, graph, view? }`),
 * 3. a bare graph (`{ nodes, edges }`) — legacy payloads.
 */
export function parseEnvelope(raw: unknown): ImportOutcome {
  if (raw === null || raw === undefined || raw === "") {
    return { ok: false, code: "empty", message: "Пустой патч" };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") return { ok: false, code: "empty", message: "Пустой патч" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, code: "not-json", message: "Это не JSON-файл патча" };
    }
    return parseEnvelope(parsed);
  }
  if (typeof raw !== "object") {
    return { ok: false, code: "not-a-patch", message: "Неизвестный формат патча" };
  }

  const candidate = raw as Record<string, unknown>;

  // 1. Exchange envelope — check the major version before trusting the body.
  if (candidate.format === EXCHANGE_FORMAT || candidate.format === undefined) {
    const major = majorGlyph(candidate.version);
    if (candidate.format === EXCHANGE_FORMAT && major !== null && major > EXCHANGE_VERSION) {
      return {
        ok: false,
        code: "unknown-major",
        message: `Патч новее этой версии приложения (формат ${String(candidate.version)})`,
      };
    }
  }

  if (candidate.format !== undefined && candidate.format !== EXCHANGE_FORMAT) {
    const label = typeof candidate.format === "string" ? candidate.format : "поле format не строка";
    return {
      ok: false,
      code: "not-a-patch",
      message: `Неизвестный формат патча: ${label}`,
    };
  }

  // 2. Envelope or storage document: both carry `graph` + optional `view`.
  const document = patchDocumentSchema.safeParse(candidate);
  const graphSource = document.success ? document.data.graph : (candidate.graph ?? candidate);
  const graph = parseDocument(graphSource);
  if (graph) {
    return {
      ok: true,
      graph,
      stats: graphStats(graph),
      // Anything without our header (storage dump, bare graph) is a legacy payload.
      legacy: candidate.format !== EXCHANGE_FORMAT,
    };
  }

  // 3. Nothing usable survived validation.
  const hasShape = Array.isArray(candidate.nodes) || Array.isArray(candidate.graph);
  return {
    ok: false,
    code: hasShape ? "empty-graph" : "not-a-patch",
    message: hasShape
      ? "В патче не осталось ни одного корректного узла"
      : "Неизвестный формат патча",
  };
}

/**
 * Parse a share link (full URL or bare fragment) into a graph.
 *
 * Two payload shapes are accepted forever: the compressed token written today
 * (`lz:…`, see `src/graph/lz.ts`) and the plain percent-encoded JSON written by
 * earlier builds — links that were copied once must keep opening, so the old
 * reader path is a compatibility guarantee, not dead code.
 */
export function parseLink(url: string): ImportOutcome {
  const index = url.indexOf(LINK_PREFIX);
  if (index === -1) {
    return { ok: false, code: "not-a-patch", message: "В ссылке нет параметра патча" };
  }
  const payload = url.slice(index + LINK_PREFIX.length);
  if (payload.startsWith(LZ_PREFIX)) {
    const json = decompressText(payload);
    if (json === null) {
      return { ok: false, code: "not-json", message: "Ссылка повреждена: не читается патч" };
    }
    return parseEnvelope(json);
  }
  return parseEnvelope(decodeURIComponent(payload));
}

/** Strip a link down to `origin + pathname + #patch=…` when given a full URL. */
export function normalizeLink(input: string): string {
  const hashIndex = input.indexOf("#");
  if (hashIndex === -1) return input;
  return input.slice(0, hashIndex);
}

/**
 * Build a share link payload: LZSS-compressed JSON, base64url-encoded.
 *
 * A patch of ~2.5 kB of JSON shrinks to ~1.5 kB of token (and from ~4.7 kB to
 * ~1.5 kB once URL-encoding is accounted for), which is what makes a link
 * sendable in a messenger. Compression is skipped when it would not pay off.
 */
export function encodeLinkPayload(envelope: ExchangeEnvelope): string {
  const json = JSON.stringify(envelope);
  const token = compressText(json);
  const plain = encodeURIComponent(json);
  return token.length < plain.length ? token : plain;
}

export function toLink(base: string, envelope: ExchangeEnvelope): string {
  const root = normalizeLink(base);
  return `${root}${LINK_PREFIX}${encodeLinkPayload(envelope)}`;
}

/** Storage-document version exposed for interoperability checks. */
export const EXCHANGE_DOCUMENT_VERSION = PATCH_DOC_VERSION;

export { parseGraph };
