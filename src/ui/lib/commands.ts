/**
 * Command palette model.
 *
 * The palette is a UI shell over this module: it builds a flat, ordered command
 * list, filters it with a forgiving subsequence matcher and keeps the keyboard
 * index in range. All pure — no React, no DOM.
 */
import { SPECS } from "../../graph/spec";
import type { NodeType } from "../../core/schema";
import type { NodeData } from "../../graph/types";

export type CommandKind = "node" | "preset" | "selection" | "patch" | "view";

export interface Command {
  /** Stable id, also used as the React key and for tests. */
  id: string;
  kind: CommandKind;
  /** Primary label shown in the list. */
  label: string;
  /** Secondary text on the right (category, shortcut…). */
  hint: string;
  /** Extra words that should match but are not displayed as the label. */
  keywords?: readonly string[];
}

export interface CommandSources {
  nodes: readonly NodeData[];
  presets: readonly { id: string; name: string }[];
}

export interface CommandAvailability {
  /** At least one node is selected. */
  hasSelection?: boolean;
  /** The in-app clipboard holds a payload. */
  hasClipboard?: boolean;
  /** Label of the step `Ctrl+Z` would revert («Перемещено 3 узла»). */
  undoLabel?: string | null;
  /** Label of the step `Ctrl+Shift+Z` would reapply. */
  redoLabel?: string | null;
}

/** Lowercase + fold the handful of Cyrillic letters that look like latin ones. */
export function normalize(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е").replace(/[й]/g, "и").replace(/\s+/g, " ").trim();
}

/**
 * Forgiving matcher: every character of the query must appear in order.
 * Returns a score (higher = better) or `null` when there is no match.
 * Exact prefix beats word-prefix beats a match in the middle.
 */
export function matchScore(haystack: string, query: string): number | null {
  if (query === "") return 0;
  const hay = normalize(haystack);
  const needle = normalize(query);
  if (hay.startsWith(needle)) return 1000 - hay.length;

  const atWord = hay.indexOf(` ${needle}`);
  if (atWord !== -1) return 800 - atWord;

  const direct = hay.indexOf(needle);
  if (direct !== -1) return 600 - direct;

  // Subsequence fallback: "нсл" matches "ночная служба".
  let cursor = 0;
  let gaps = 0;
  for (const char of needle) {
    const found = hay.indexOf(char, cursor);
    if (found === -1) return null;
    gaps += found - cursor;
    cursor = found + 1;
  }
  return 300 - gaps;
}

/** "Добавить узел X" — one per node type, always available. */
function addNodeCommands(nodes: readonly NodeData[]): Command[] {
  const counts = new Map<NodeType, number>();
  for (const node of nodes) counts.set(node.type, (counts.get(node.type) ?? 0) + 1);

  return Object.values(SPECS).map((spec) => {
    const count = counts.get(spec.type) ?? 0;
    return {
      id: `node-add:${spec.type}`,
      kind: "node" as const,
      label: `Добавить: ${spec.title}`,
      hint: `${spec.category}${count > 0 ? ` · ${count} в патче` : ""}`,
      keywords: [spec.type, spec.category],
    };
  });
}

/** "Перейти к узлу" — one per existing node instance, in graph order. */
function focusNodeCommands(nodes: readonly NodeData[]): Command[] {
  return nodes.map((node, index) => {
    const spec = SPECS[node.type];
    return {
      id: `node-focus:${node.id}`,
      kind: "node" as const,
      label: `Перейти: ${spec.title}`,
      hint: `#${index + 1} · ${Math.round(node.x)},${Math.round(node.y)}`,
      keywords: [node.type, spec.category],
    };
  });
}

function presetCommands(sources: CommandSources): Command[] {
  return sources.presets.map((preset) => ({
    id: `preset:${preset.id}`,
    kind: "preset" as const,
    label: `Патч: ${preset.name}`,
    hint: "пресет",
    keywords: [preset.id],
  }));
}

function patchCommands(): Command[] {
  return [
    { id: "patch:export", kind: "patch", label: "Экспорт патча", hint: ".organum.json" },
    { id: "patch:share", kind: "patch", label: "Скопировать ссылку", hint: "#patch=" },
    { id: "patch:import", kind: "patch", label: "Импорт патча из файла", hint: "файл" },
  ];
}

function selectionCommands({
  hasSelection = false,
  hasClipboard = false,
  undoLabel = null,
  redoLabel = null,
}: CommandAvailability): Command[] {
  const blocked = (available: boolean) => (available ? [] : ["недоступно"]);
  return [
    { id: "view:fit", kind: "view", label: "Вписать патч в экран", hint: "F" },
    {
      id: "selection:all",
      kind: "selection",
      label: "Выделить все узлы",
      hint: "Ctrl+A",
    },
    {
      id: "selection:delete",
      kind: "selection",
      label: "Удалить выделенное",
      hint: "Del",
      keywords: blocked(hasSelection),
    },
    {
      id: "selection:copy",
      kind: "selection",
      label: "Копировать выделенное",
      hint: "Ctrl+C",
      keywords: blocked(hasSelection),
    },
    {
      id: "selection:paste",
      kind: "selection",
      label: "Вставить",
      hint: "Ctrl+V",
      keywords: blocked(hasClipboard),
    },
    {
      id: "selection:duplicate",
      kind: "selection",
      label: "Дублировать выделенное",
      hint: "Ctrl+D",
      keywords: blocked(hasSelection),
    },
    {
      id: "history:undo",
      kind: "view",
      label: undoLabel ? `Отменить: ${undoLabel}` : "Отменить",
      hint: "Ctrl+Z",
      keywords: undoLabel ? [] : ["недоступно"],
    },
    {
      id: "history:redo",
      kind: "view",
      label: redoLabel ? `Повторить: ${redoLabel}` : "Повторить",
      hint: "Ctrl+Shift+Z",
    },
  ];
}

/** Full ordered command list (patch actions first, then view, then nodes). */
export function buildCommands(
  sources: CommandSources,
  availability: boolean | CommandAvailability = false,
): Command[] {
  // `boolean` is the historical signature: it meant `hasSelection`.
  const flags: CommandAvailability =
    typeof availability === "boolean" ? { hasSelection: availability } : availability;
  return [
    ...patchCommands(),
    ...selectionCommands(flags),
    ...presetCommands(sources),
    ...focusNodeCommands(sources.nodes),
    ...addNodeCommands(sources.nodes),
  ];
}

/** Filter + rank commands for a query, preserving the base order on ties. */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  if (query.trim() === "") return [...commands];
  const scored: { command: Command; score: number; index: number }[] = [];
  commands.forEach((command, index) => {
    const candidates = [command.label, command.hint, ...(command.keywords ?? [])];
    let best: number | null = null;
    for (const candidate of candidates) {
      const score = matchScore(candidate, query);
      if (score === null) continue;
      best = best === null ? score : Math.max(best, score);
    }
    if (best !== null) scored.push({ command, score: best, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.command);
}

/** Move the highlighted row, clamping at both ends (no wrap: predictable). */
export function stepIndex(current: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return Math.max(0, Math.min(length - 1, current + delta));
}

/** Keep the index valid when the filtered list shrinks. */
export function clampIndex(index: number, length: number): number {
  if (length === 0) return 0;
  return Math.max(0, Math.min(length - 1, index));
}
