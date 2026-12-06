import { useEffect } from "react";
import { saveToStorage } from "../../graph/persistence";
import type { Graph } from "../../graph/types";

/**
 * Debounced autosave to localStorage.
 *
 * Browsers swallow writes during heavy audio work, so failures are reported as
 * a boolean rather than thrown; the caller decides whether to surface them.
 */
export function useAutosave(graph: Graph, onResult?: (ok: boolean) => void, delayMs = 300): void {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const ok = saveToStorage(localStorage, graph);
        onResult?.(ok);
      } catch {
        onResult?.(false);
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [graph, delayMs, onResult]);
}
