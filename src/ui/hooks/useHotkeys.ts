import { useEffect } from "react";

export interface HotkeyMap {
  /** Called for Space (play/pause) when focus is outside interactive controls. */
  onToggle?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFit?: () => void;
  /** Delete/Backspace: remove the current selection. */
  onDelete?: () => void;
  /** Ctrl/Cmd+A: select every node. */
  onSelectAll?: () => void;
  /** Arrow keys: nudge the selection by a world-space delta. */
  onNudge?: (dx: number, dy: number) => void;
  /** Ctrl/Cmd+K: open the command palette. */
  onPalette?: () => void;
  /** Ctrl/Cmd+C: copy the selection. */
  onCopy?: () => void;
  /** Ctrl/Cmd+V: paste with a fresh id set. */
  onPaste?: () => void;
  /** Ctrl/Cmd+D: duplicate the selection. */
  onDuplicate?: () => void;
}

const NUDGE_STEP = 4;
const NUDGE_STEP_FAST = 24;

const EDITABLE = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // `isContentEditable` is missing in jsdom and unreliable on detached nodes, so
  // the attribute walk is the dependable check for rich-text targets.
  const editableHost =
    target.closest('[contenteditable=""], [contenteditable="true"]') ??
    target.closest("[contenteditable]");
  return EDITABLE.has(target.tagName) || target.isContentEditable || editableHost !== null;
}

/** Space belongs to focused controls, not the transport. */
function isSpaceControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      'button, a[href], summary, [role="button"], [role="slider"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="checkbox"], [role="switch"], [role="radio"], [role="option"], [role="tab"]',
    ) !== null
  );
}

/** Global keyboard shortcuts. All handlers are ignored while typing. */
export function useHotkeys(handlers: HotkeyMap): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      // Modal dialogs own the keyboard even if focus briefly escapes; nonmodal
      // panels and context menus own keys only while the event originates there.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="dialog"], [data-context-menu]')
      )
        return;
      const mod = event.metaKey || event.ctrlKey;

      if (event.code === "Space" && !event.repeat && !mod && !event.altKey) {
        if (isSpaceControl(event.target) || !handlers.onToggle) return;
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        handlers.onToggle?.();
        return;
      }
      if (mod && event.key.toLowerCase() === "c") {
        if (!handlers.onCopy) return;
        event.preventDefault();
        handlers.onCopy();
        return;
      }
      if (mod && event.key.toLowerCase() === "v") {
        if (!handlers.onPaste) return;
        event.preventDefault();
        handlers.onPaste();
        return;
      }
      if (mod && event.key.toLowerCase() === "d") {
        if (!handlers.onDuplicate) return;
        event.preventDefault();
        handlers.onDuplicate();
        return;
      }
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) handlers.onRedo?.();
        else handlers.onUndo?.();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        handlers.onRedo?.();
        return;
      }
      if (event.key.toLowerCase() === "f" && !mod) {
        handlers.onFit?.();
        return;
      }
      if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        handlers.onPalette?.();
        return;
      }
      if (mod && event.key.toLowerCase() === "a") {
        event.preventDefault();
        handlers.onSelectAll?.();
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && !mod) {
        event.preventDefault();
        handlers.onDelete?.();
        return;
      }
      if (handlers.onNudge && event.key.startsWith("Arrow")) {
        const step = event.shiftKey ? NUDGE_STEP_FAST : NUDGE_STEP;
        const delta: Record<string, [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        const move = delta[event.key];
        if (!move) return;
        event.preventDefault();
        handlers.onNudge(move[0], move[1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
