import { useCallback, useMemo, useReducer } from "react";
import { patchReducer, type PatchAction } from "../../graph/actions";
import { buildHistoryPreview, type HistorySnapshot } from "../lib/history";
import type { Graph } from "../../graph/types";

const LIMIT = 100;

interface HistoryState {
  past: Graph[];
  present: Graph;
  future: Graph[];
}

type HistoryAction =
  { type: "do"; action: PatchAction; record: boolean } | { type: "undo" } | { type: "redo" };

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case "do": {
      const next = patchReducer(state.present, action.action);
      if (next === state.present) return state;
      return {
        past: action.record ? [...state.past, state.present].slice(-LIMIT) : state.past,
        present: next,
        future: [],
      };
    }
    case "undo": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, LIMIT),
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return { past: [...state.past, state.present].slice(-LIMIT), present: next, future: rest };
    }
  }
}

export interface PatchHistory {
  graph: Graph;
  canUndo: boolean;
  canRedo: boolean;
  /** Apply an action and record it for undo. */
  dispatch: (action: PatchAction) => void;
  /** Apply an action without creating an undo step (e.g. live dragging). */
  applyTransient: (action: PatchAction) => void;
  undo: () => void;
  redo: () => void;
  /** Replace the whole graph (preset load) as an undoable step. */
  reset: (graph: Graph) => void;
  /** Labelled view of the stack for the history panel and hotkey hints. */
  snapshot: HistorySnapshot;
  /** Label of the step `undo()` would revert, if any. */
  undoLabel: string | null;
  /** Label of the step `redo()` would reapply, if any. */
  redoLabel: string | null;
}

/** Reducer + undo/redo stack for the patch graph. */
export function usePatchHistory(initial: Graph): PatchHistory {
  const [state, rawDispatch] = useReducer(historyReducer, {
    past: [],
    present: initial,
    future: [],
  });

  const dispatch = useCallback(
    (action: PatchAction) => rawDispatch({ type: "do", action, record: true }),
    [],
  );
  const applyTransient = useCallback(
    (action: PatchAction) => rawDispatch({ type: "do", action, record: false }),
    [],
  );
  const undo = useCallback(() => rawDispatch({ type: "undo" }), []);
  const redo = useCallback(() => rawDispatch({ type: "redo" }), []);
  const reset = useCallback(
    (graph: Graph) =>
      rawDispatch({ type: "do", action: { type: "graph/load", graph }, record: true }),
    [],
  );

  return useMemo(() => {
    const snapshot = buildHistoryPreview(state.past, state.present, state.future);
    return {
      graph: state.present,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      dispatch,
      applyTransient,
      undo,
      redo,
      reset,
      snapshot,
      undoLabel: snapshot.entries.find((entry) => entry.direction === "past")?.label ?? null,
      redoLabel: snapshot.entries.find((entry) => entry.direction === "future")?.label ?? null,
    };
  }, [state, dispatch, applyTransient, undo, redo, reset]);
}
