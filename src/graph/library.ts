/**
 * Named patch slots — the local patch library.
 *
 * A slot is a saved snapshot of a patch that lives *next to* the autosaved
 * working document, so "keep this one" never means "lose the thing I was
 * editing". Storage is the same `KeyValueStorage` contract the autosave uses, so
 * everything here is testable with a plain object and never touches the DOM.
 *
 * Rules that matter:
 * - the library is bounded (slot count and per-slot size) so one runaway patch
 *   cannot fill a 5 MB origin quota and silently break autosave;
 * - every read is validated; a corrupt slot is reported, not thrown;
 * - ids are content-independent and monotonic-ish (`slot-<timestamp>-<n>`) so a
 *   list can be sorted and rationalised about without trusting a clock only.
 */
import { graphStats, type PatchStats } from "./interchange";
import { parseDocument } from "./persistence";
import type { Graph } from "./types";

/** Storage key holding the whole library document. */
export const LIBRARY_STORAGE_KEY = "organum-infinitum:library:v1";
/** Version of the library *container* (not of the patches inside it). */
export const LIBRARY_VERSION = 1;
/** Hard caps: the library is a shelf, not a warehouse. */
export const MAX_SLOTS = 24;
/** Reject a slot whose serialised graph exceeds this (≈ 4× the default patch). */
export const MAX_SLOT_BYTES = 64 * 1024;
/** Longest accepted slot name, after trimming. */
export const MAX_SLOT_NAME = 48;

export interface PatchSlot {
  id: string;
  name: string;
  /** ISO timestamp of when the slot was written. */
  savedAt: string;
  graph: Graph;
  stats: PatchStats;
}

export interface SlotSummary {
  id: string;
  name: string;
  savedAt: string;
  stats: PatchStats;
}

export interface LibraryDocument {
  version: typeof LIBRARY_VERSION;
  slots: PatchSlot[];
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type LibraryErrorCode =
  "empty-name" | "name-too-long" | "empty-graph" | "too-large" | "full" | "not-found" | "storage";

export interface LibraryFailure {
  ok: false;
  code: LibraryErrorCode;
  message: string;
}

export type LibraryResult<T> = { ok: true; value: T } | LibraryFailure;

function fail(code: LibraryErrorCode, message: string): LibraryFailure {
  return { ok: false, code, message };
}

/** Trim and collapse whitespace; a name is a label, not free-form text. */
export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/** Summaries for the UI, newest first — the list never carries graph bodies. */
export function summarize(slots: readonly PatchSlot[]): SlotSummary[] {
  return slots
    .map(({ id, name, savedAt, stats }) => ({ id, name, savedAt, stats }))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt) || b.id.localeCompare(a.id));
}

/** Read the library. An unreadable container yields an empty library, never a throw. */
export function readLibrary(store: KeyValueStore): PatchSlot[] {
  let raw: string | null;
  try {
    raw = store.getItem(LIBRARY_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  return parseLibraryDocument(parsed);
}

/**
 * Validate a library document, dropping individual bad slots.
 *
 * A single corrupt slot must not cost the user the rest of the shelf, so this is
 * deliberately permissive at the container level and strict per slot.
 */
export function parseLibraryDocument(raw: unknown): PatchSlot[] {
  if (!raw || typeof raw !== "object") return [];
  const candidate = raw as { version?: unknown; slots?: unknown };
  if (candidate.version !== LIBRARY_VERSION) return [];
  if (!Array.isArray(candidate.slots)) return [];

  const slots: PatchSlot[] = [];
  const seen = new Set<string>();
  for (const entry of candidate.slots) {
    if (!entry || typeof entry !== "object") continue;
    const slot = entry as Partial<PatchSlot>;
    if (typeof slot.id !== "string" || slot.id === "") continue;
    if (typeof slot.name !== "string") continue;
    if (typeof slot.savedAt !== "string") continue;
    if (seen.has(slot.id)) continue;
    const graph = parseDocument(slot.graph);
    if (!graph) continue;
    seen.add(slot.id);
    slots.push({
      id: slot.id,
      name: normalizeName(slot.name) || "Без имени",
      savedAt: slot.savedAt,
      graph,
      stats: graphStats(graph),
    });
  }
  return slots;
}

/** Serialise the library for storage. */
export function toLibraryDocument(slots: readonly PatchSlot[]): LibraryDocument {
  return { version: LIBRARY_VERSION, slots: [...slots] };
}

/** `slot-2026-12-05T14-32-10-123Z-4` — sortable by time, unique by counter. */
export function makeSlotId(now: Date, existing: readonly PatchSlot[]): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  let counter = existing.length + 1;
  const taken = new Set(existing.map((slot) => slot.id));
  let id = `slot-${stamp}-${counter}`;
  while (taken.has(id)) {
    counter += 1;
    id = `slot-${stamp}-${counter}`;
  }
  return id;
}

/** Byte size of the serialised graph, as storage would count it. */
export function slotSize(graph: Graph): number {
  return JSON.stringify(graph).length;
}

export interface SaveInput {
  name: string;
  graph: Graph;
  now?: Date;
  /** Save over an existing slot instead of appending. */
  replaceId?: string;
}

/**
 * Save a patch into the library, returning the new shelf.
 *
 * Existing names are *not* unique: two patches may legitimately share a name
 * («Ночная служба (медленнее)»), and silently renaming would be worse than
 * letting the user see a duplicate.
 */
export function saveSlot(
  slots: readonly PatchSlot[],
  input: SaveInput,
): LibraryResult<PatchSlot[]> {
  const name = normalizeName(input.name);
  if (name === "") return fail("empty-name", "У слота должно быть имя");
  if (name.length > MAX_SLOT_NAME) {
    return fail("name-too-long", `Имя длиннее ${MAX_SLOT_NAME} символов`);
  }
  if (input.graph.nodes.length === 0) return fail("empty-graph", "Пустой патч нечего сохранять");
  if (slotSize(input.graph) > MAX_SLOT_BYTES) {
    return fail("too-large", "Патч слишком большой для одного слота");
  }

  const now = input.now ?? new Date();
  const slot: PatchSlot = {
    id: input.replaceId ?? makeSlotId(now, slots),
    name,
    savedAt: now.toISOString(),
    graph: input.graph,
    stats: graphStats(input.graph),
  };

  if (input.replaceId) {
    const index = slots.findIndex((entry) => entry.id === input.replaceId);
    if (index === -1) return fail("not-found", "Слот не найден — возможно, его удалили");
    const next = [...slots];
    next[index] = slot;
    return { ok: true, value: next };
  }

  if (slots.length >= MAX_SLOTS) {
    return fail("full", `В библиотеке уже ${MAX_SLOTS} слота — удалите лишние`);
  }
  return { ok: true, value: [...slots, slot] };
}

/** Remove a slot. Deleting something already gone is reported, not silently ignored. */
export function removeSlot(slots: readonly PatchSlot[], id: string): LibraryResult<PatchSlot[]> {
  const next = slots.filter((slot) => slot.id !== id);
  if (next.length === slots.length) return fail("not-found", "Слот не найден");
  return { ok: true, value: next };
}

/** Rename in place, keeping everything else (graph, timestamp) untouched. */
export function renameSlot(
  slots: readonly PatchSlot[],
  id: string,
  rawName: string,
): LibraryResult<PatchSlot[]> {
  const name = normalizeName(rawName);
  if (name === "") return fail("empty-name", "У слота должно быть имя");
  if (name.length > MAX_SLOT_NAME) {
    return fail("name-too-long", `Имя длиннее ${MAX_SLOT_NAME} символов`);
  }
  const index = slots.findIndex((slot) => slot.id === id);
  if (index === -1) return fail("not-found", "Слот не найден");
  const next = [...slots];
  next[index] = { ...next[index], name };
  return { ok: true, value: next };
}

/** Look a slot up by id (the UI needs the graph body to load it). */
export function findSlot(slots: readonly PatchSlot[], id: string): PatchSlot | null {
  return slots.find((slot) => slot.id === id) ?? null;
}

/** Write the shelf to storage. Storage failures (quota) are reported, not thrown. */
export function writeLibrary(
  store: KeyValueStore,
  slots: readonly PatchSlot[],
): LibraryResult<void> {
  try {
    store.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(toLibraryDocument(slots)));
    return { ok: true, value: undefined };
  } catch {
    return fail("storage", "Не хватило места в браузере — освободите слоты");
  }
}

/**
 * A fresh, unused name for «Сохранить как…» prompts.
 *
 * Only names are read, so summaries suffice — the UI never needs to carry graph
 * bodies just to propose a label.
 */
export function suggestSlotName(slots: readonly { name: string }[], base = "Мой патч"): string {
  const taken = new Set(slots.map((slot) => slot.name));
  if (!taken.has(base)) return base;
  let counter = 2;
  while (taken.has(`${base} ${counter}`)) counter += 1;
  return `${base} ${counter}`;
}
