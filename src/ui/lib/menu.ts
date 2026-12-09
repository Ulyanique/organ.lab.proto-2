/**
 * Context menu model.
 *
 * Menus are data, not markup: the canvas asks "what can be done here?" and gets a
 * flat list of items with a disabled reason, which keeps the menu and the command
 * palette talking about the same actions and makes the availability rules testable
 * without a DOM.
 */
import { PORT_TYPE_LABEL, type PortType } from "../../graph/specTypes";
import type { NodeType } from "../../core/schema";
import { SPECS } from "../../graph/spec";
import type { NodeData } from "../../graph/types";

export type MenuItem =
  | {
      kind: "action";
      id: string;
      label: string;
      /** Keyboard shortcut shown on the right; decorative only. */
      shortcut?: string;
      disabled?: boolean;
      /** Why the action is unavailable — shown instead of the shortcut. */
      reason?: string;
      /** Renders in the "danger" tone (delete). */
      danger?: boolean;
    }
  | { kind: "separator"; id: string }
  | { kind: "heading"; id: string; label: string };

export interface MenuRequest {
  /** Where the pointer was, in screen coordinates (viewport-relative). */
  x: number;
  y: number;
  /** Canvas-space anchor captured when the menu opened. */
  world?: { x: number; y: number };
  /** Target under the pointer, if any. */
  target:
    | { kind: "node"; id: string }
    | { kind: "port"; id: string; name: string }
    | { kind: "edge"; id: string }
    | null;
}

export const SEPARATOR: MenuItem = { kind: "separator", id: "sep" };
export const heading = (id: string, label: string): MenuItem => ({ kind: "heading", id, label });

/** Keep a menu fully inside the viewport: flip up/left when it would overflow. */
export function placeMenu(
  point: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
): { x: number; y: number } {
  const x = point.x + size.width + margin > viewport.width ? point.x - size.width : point.x;
  const y = point.y + size.height + margin > viewport.height ? point.y - size.height : point.y;
  return {
    // Clamp as a last resort: a menu taller than the screen still has to start on it.
    x: Math.max(margin, Math.min(x, viewport.width - size.width - margin)),
    y: Math.max(margin, Math.min(y, viewport.height - size.height - margin)),
  };
}

/** Menu for the empty canvas. */
export function canvasMenu(options: {
  hasClipboard: boolean;
  canUndo: boolean;
  canRedo: boolean;
  nodeCount: number;
}): MenuItem[] {
  const { hasClipboard, canUndo, canRedo, nodeCount } = options;
  return [
    heading("h-add", "Добавить"),
    ...addNodeItems(),
    SEPARATOR,
    {
      kind: "action",
      id: "selection:paste",
      label: "Вставить",
      shortcut: "Ctrl+V",
      disabled: !hasClipboard,
      reason: "буфер пуст",
    },
    {
      kind: "action",
      id: "selection:all",
      label: "Выбрать всё",
      shortcut: "Ctrl+A",
      disabled: nodeCount === 0,
      reason: "пусто",
    },
    SEPARATOR,
    {
      kind: "action",
      id: "history:undo",
      label: "Отменить",
      shortcut: "Ctrl+Z",
      disabled: !canUndo,
      reason: "нечего отменять",
    },
    {
      kind: "action",
      id: "history:redo",
      label: "Повторить",
      shortcut: "Ctrl+Shift+Z",
      disabled: !canRedo,
      reason: "нечего повторять",
    },
    SEPARATOR,
    { kind: "action", id: "view:fit", label: "Вписать патч", shortcut: "F" },
  ];
}

/** Menu for a node. `selectionSize` includes the node itself. */
export function nodeMenu(options: {
  node: NodeData;
  selectionSize: number;
  hasClipboard: boolean;
}): MenuItem[] {
  const { node, selectionSize, hasClipboard } = options;
  const title = SPECS[node.type].title;
  const plural = selectionSize > 1;
  return [
    heading("h-target", plural ? `${selectionSize} узла` : title),
    {
      kind: "action",
      id: "selection:duplicate",
      label: plural ? "Дублировать выделенные" : "Дублировать",
      shortcut: "Ctrl+D",
    },
    { kind: "action", id: "selection:copy", label: "Копировать", shortcut: "Ctrl+C" },
    { kind: "action", id: "node:focus", label: "В центр", shortcut: "" },
    { kind: "action", id: "node:disconnect", label: "Отсоединить связи", shortcut: "" },
    SEPARATOR,
    {
      kind: "action",
      id: "selection:delete",
      label: plural ? `Удалить ${selectionSize} узла` : "Удалить узел",
      shortcut: "Del",
      danger: true,
    },
    SEPARATOR,
    {
      kind: "action",
      id: "selection:paste",
      label: "Вставить рядом",
      shortcut: "Ctrl+V",
      disabled: !hasClipboard,
      reason: "буфер пуст",
    },
  ];
}

/**
 * Menu for a single cable. Titled by its endpoints rather than by id: a slice of a
 * uuid identifies the cable to the code and to nobody else.
 */
export function edgeMenu(options: { from?: string; to?: string } = {}): MenuItem[] {
  const { from, to } = options;
  const title = from && to ? `${from} → ${to}` : "Связь";
  return [
    heading("h-edge", title),
    {
      kind: "action",
      id: "edge:delete",
      label: "Разорвать связь",
      shortcut: "Del",
      danger: true,
    },
  ];
}

/** Menu for a port: what can be plugged in here. */
export function portMenu(options: { direction: "in" | "out"; type: PortType }): MenuItem[] {
  const flow = options.direction === "in" ? "вход" : "выход";
  return [
    heading("h-port", `${flow} · ${PORT_TYPE_LABEL[options.type]}`),
    { kind: "action", id: "edge:delete", label: "Отсоединить", danger: true },
  ];
}

/** The "add" section, reused by the canvas menu and the compact palette. */
export function addNodeItems(): MenuItem[] {
  return Object.values(SPECS).map((spec) => ({
    kind: "action" as const,
    id: `node-add:${spec.type}`,
    label: spec.title,
    disabled: false,
  }));
}

/** Roving-focus order: only actionable items are reachable. */
export function actionableIndexes(items: readonly MenuItem[]): number[] {
  return items.flatMap((item, index) => (item.kind === "action" && !item.disabled ? [index] : []));
}

/** Move the highlight by `delta`, wrapping, skipping separators/headings/disabled. */
export function stepActionable(items: readonly MenuItem[], current: number, delta: number): number {
  const usable = actionableIndexes(items);
  if (usable.length === 0) return -1;
  const at = usable.indexOf(current);
  if (at === -1) return delta > 0 ? usable[0] : usable[usable.length - 1];
  const next = (at + delta + usable.length) % usable.length;
  return usable[next];
}

/** Node types offered first in the menu, so the most-used ones are not buried. */
export const MENU_ADD_ORDER: readonly NodeType[] = ["harmony", "melody", "organ", "output"];
