/**
 * Human-readable labels for undo/redo steps.
 *
 * The history stack stores plain graphs; this module recovers *what the user did*
 * by diffing consecutive graphs. That keeps the reducer free of bookkeeping (no
 * command objects threaded through every action) and means a preset switch or an
 * imported patch still reads sensibly.
 *
 * Pure: no React, no DOM — unit-tested in `tests/ui/history.test.ts`.
 */
import { SPECS } from "../../graph/spec";
import type { NodeType } from "../../core/schema";
import type { Graph, NodeData } from "../../graph/types";

export interface StepSummary {
  /** Short verb phrase, e.g. «Перемещено 3 узла». */
  label: string;
  /** Optional detail, e.g. «Фильтр, Эхо». */
  detail?: string;
}

const TITLE_BY_TYPE = new Map<NodeType, string>(
  Object.values(SPECS).map((spec) => [spec.type, spec.title]),
);

function titleOf(type: NodeType): string {
  return TITLE_BY_TYPE.get(type) ?? type;
}

/** Russian plural for «узел»: 1 узел / 2 узла / 5 узлов. */
export function pluralNodes(count: number): string {
  return `${count} ${nodeWord(count)}`;
}

function nodeWord(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "узел";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "узла";
  return "узлов";
}

/** Russian plural for «кабель»: 1 кабель / 2 кабеля / 5 кабелей. */
export function pluralCables(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "кабель"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "кабеля"
        : "кабелей";
  return `${count} ${word}`;
}

/** Comma-joined node titles, capped with «и ещё N». */
function describeNodes(graph: Graph, ids: readonly string[]): string | undefined {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const titles = ids
    .map((id) => byId.get(id))
    .filter((node): node is NodeData => node !== undefined)
    .map((node) => titleOf(node.type));
  if (titles.length === 0) return undefined;
  const shown = titles.slice(0, 3).join(", ");
  return titles.length > 3 ? `${shown} и ещё ${titles.length - 3}` : shown;
}

function idsOf(graph: Graph): Set<string> {
  return new Set(graph.nodes.map((node) => node.id));
}

function movedIds(from: Graph, to: Graph): string[] {
  const before = new Map(from.nodes.map((node) => [node.id, node]));
  return to.nodes
    .filter((node) => {
      const old = before.get(node.id);
      return old !== undefined && (old.x !== node.x || old.y !== node.y);
    })
    .map((node) => node.id);
}

function changedParams(from: Graph, to: Graph): NodeData[] {
  const before = new Map(from.nodes.map((node) => [node.id, node]));
  return to.nodes.filter((node) => {
    const old = before.get(node.id);
    return old !== undefined && old.params !== node.params;
  });
}

/**
 * Label a transition between two graph states.
 *
 * Structural changes (nodes appearing or disappearing) win over cable changes,
 * because a paste adds both and «Вставлено 2 узла» says more than «Соединено».
 */
export function describeTransition(from: Graph, to: Graph): StepSummary {
  const before = idsOf(from);
  const after = idsOf(to);
  const added = to.nodes.filter((node) => !before.has(node.id)).map((node) => node.id);
  const removed = from.nodes.filter((node) => !after.has(node.id)).map((node) => node.id);
  const moved = movedIds(from, to);
  const changed = changedParams(from, to);

  const edgesBefore = new Set(from.edges.map((edge) => edge.id));
  const edgesAfter = new Set(to.edges.map((edge) => edge.id));
  const newEdges = [...edgesAfter].filter((id) => !edgesBefore.has(id)).length;
  const goneEdges = [...edgesBefore].filter((id) => !edgesAfter.has(id)).length;

  if (added.length > 0 && removed.length === 0) {
    if (added.length === 1) {
      const only = to.nodes.find((node) => node.id === added[0]);
      return {
        label: `Добавлен «${only ? titleOf(only.type) : "узел"}»`,
        detail: moved.length > 0 ? "перенесено" : undefined,
      };
    }
    return { label: `Вставлено ${pluralNodes(added.length)}`, detail: describeNodes(to, added) };
  }
  if (removed.length > 0 && added.length === 0) {
    return {
      label: `Удалено ${pluralNodes(removed.length)}`,
      detail: describeNodes(from, removed),
    };
  }
  if (moved.length > 0) {
    return {
      label: moved.length === 1 ? "Перемещён узел" : `Перемещено ${pluralNodes(moved.length)}`,
      detail: describeNodes(to, moved),
    };
  }
  if (changed.length > 0) {
    const only = changed.length === 1 ? changed[0] : undefined;
    return {
      label: "Изменён параметр",
      detail: only
        ? titleOf(only.type)
        : describeNodes(
            to,
            changed.map((node) => node.id),
          ),
    };
  }
  if (newEdges > 0) return { label: `Соединено: ${pluralCables(newEdges)}` };
  if (goneEdges > 0) return { label: `Отсоединено: ${pluralCables(goneEdges)}` };
  return {
    label: "Изменён патч",
    detail: `${pluralNodes(to.nodes.length)} · ${pluralCables(to.edges.length)}`,
  };
}

/** Cap for the visible history list; the undo stack itself keeps 100 steps. */
export const HISTORY_PREVIEW = 8;

export interface HistoryEntry extends StepSummary {
  /** `past` → undoable, `future` → redoable. */
  direction: "past" | "future";
  /** 0 = nearest step.
   * For `past`, distance 0 is what a second `undo()` will revert. */
  distance: number;
}

export interface HistorySnapshot {
  entries: readonly HistoryEntry[];
  /** True when steps were dropped from the preview. */
  truncated: boolean;
}

/**
 * Build the visible list: nearest undo step first, then the redo steps.
 *
 * States are `past[0..n-1] → present → future[0..m-1]`, so the step that undoes
 * back to `past[k]` is exactly the transition `past[k] → past[k + 1]` (with
 * `present` standing in for `past[n]`).
 */
export function buildHistoryPreview(
  past: readonly Graph[],
  present: Graph,
  future: readonly Graph[],
  limits: { past?: number; future?: number } = {},
): HistorySnapshot {
  const pastLimit = limits.past ?? HISTORY_PREVIEW;
  const futureLimit = limits.future ?? 4;
  const entries: HistoryEntry[] = [];

  const first = Math.max(0, past.length - pastLimit);
  for (let index = past.length - 1; index >= first; index -= 1) {
    const from = past[index];
    if (!from) break;
    const to = index + 1 < past.length ? (past[index + 1] ?? present) : present;
    entries.push({
      ...describeTransition(from, to),
      direction: "past",
      distance: past.length - 1 - index,
    });
  }

  for (let index = 0; index < future.length && index < futureLimit; index += 1) {
    const next = future[index];
    if (!next) break;
    const from = index === 0 ? present : (future[index - 1] ?? present);
    entries.push({
      ...describeTransition(from, next),
      direction: "future",
      distance: index,
    });
  }

  return {
    entries,
    truncated: past.length + future.length > entries.length,
  };
}
