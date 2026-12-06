/**
 * Selection logic for the patch canvas.
 *
 * Selection is a set of node ids plus a "primary" node — the one whose parameters
 * and keyboard nudges apply. Everything here is pure so the canvas stays a thin
 * pointer-event shell and the rules are unit-testable without a DOM.
 */

export interface Selection {
  ids: readonly string[];
  /** Node that owns the focus ring; always a member of `ids` when non-null. */
  primary: string | null;
}

export const EMPTY_SELECTION: Selection = Object.freeze({ ids: [], primary: null });

export function isEmpty(selection: Selection): boolean {
  return selection.ids.length === 0;
}

export function has(selection: Selection, id: string): boolean {
  return selection.ids.includes(id);
}

/** Select exactly one node, or clear with `null`. */
export function select(id: string | null): Selection {
  return id === null ? EMPTY_SELECTION : { ids: [id], primary: id };
}

/** Add or remove a node without touching the rest of the selection. */
export function toggle(selection: Selection, id: string): Selection {
  if (has(selection, id)) {
    const ids = selection.ids.filter((current) => current !== id);
    return {
      ids,
      primary: selection.primary === id ? (ids[ids.length - 1] ?? null) : selection.primary,
    };
  }
  return { ids: [...selection.ids, id], primary: id };
}

/** Extend the selection to include `id` (used by shift-drag / shift-click). */
export function extend(selection: Selection, id: string): Selection {
  if (has(selection, id)) return selection;
  return { ids: [...selection.ids, id], primary: id };
}

/** Shift-click semantics: add when absent, drop when present. */
export function shiftClick(selection: Selection, id: string): Selection {
  return toggle(selection, id);
}

/** Drop ids that no longer exist (after delete, undo, import). */
export function prune(selection: Selection, existing: readonly string[]): Selection {
  const alive = new Set(existing);
  const ids = selection.ids.filter((id) => alive.has(id));
  if (ids.length === selection.ids.length) return selection;
  return {
    ids,
    primary:
      selection.primary && alive.has(selection.primary) ? selection.primary : (ids[0] ?? null),
  };
}

/** Build a selection from ids, keeping the first as primary. */
export function fromIds(ids: readonly string[], primary?: string): Selection {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return EMPTY_SELECTION;
  const head = primary && unique.includes(primary) ? primary : unique[0];
  return { ids: unique, primary: head };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Normalise a drag (any direction) into a positive-size world-space box. */
export function boxFromDrag(start: { x: number; y: number }, end: { x: number; y: number }): Box {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export interface NodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ids of nodes whose rectangle intersects the marquee box (touching counts). */
export function idsInBox(nodes: readonly NodeBox[], box: Box): string[] {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return nodes
    .filter(
      (node) =>
        node.x <= right &&
        node.x + node.width >= box.x &&
        node.y <= bottom &&
        node.y + node.height >= box.y,
    )
    .map((node) => node.id);
}

/**
 * Collapse a selection into one undoable change: move and/or delete nodes.
 * Pure callback shape so the hook can stay React-agnostic.
 */
export interface SelectionEdit {
  moves: readonly { id: string; x: number; y: number }[];
  removals: readonly string[];
}
