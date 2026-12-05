import { useEffect } from "react";

export interface HotkeyMap {
  /** Called for Space (play/pause) when focus is not in a text field. */
  onToggle?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFit?: () => void;
}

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

/** Global keyboard shortcuts. All handlers are ignored while typing. */
export function useHotkeys(handlers: HotkeyMap): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;

      if (event.code === "Space" && !event.repeat && !mod) {
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        handlers.onToggle?.();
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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
