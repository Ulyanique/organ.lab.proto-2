import { useCallback, useMemo, useReducer } from "react";
import { patchReducer, type PatchAction } from "../../graph/actions";
import { buildHistoryPreview, type HistorySnapshot } from "../lib/history";
import type { Graph } from "../../graph/types";

const LIMIT = 100;

interface HistoryState {
  past: Graph[];
  present: Graph;
  future: Graph[];
  group: {
    token: symbol;
    past: Graph[];
    present: Graph;
    future: Graph[];
  } | null;
}

type HistoryAction =
  | { type: "do"; action: PatchAction; record: boolean; group?: symbol }
  | { type: "undo" }
  | { type: "redo" };

/** Compare graph values so returning a grouped gesture to its start is a no-op. */
function sameGraph(a: Graph, b: Graph): boolean {
  if (a === b) return true;
  if (a.nodes.length !== b.nodes.length || a.edges.length !== b.edges.length) return false;
  const nodesEqual = a.nodes.every((node, index) => {
    const other = b.nodes[index];
    if (node === other) return true;
    if (
      node.id !== other.id ||
      node.type !== other.type ||
      node.x !== other.x ||
      node.y !== other.y
    )
      return false;
    const keys = Object.keys(node.params);
    if (keys.length !== Object.keys(other.params).length) return false;
    return keys.every((key) => {
      if (!Object.hasOwn(other.params, key)) return false;
      const left = node.params[key];
      const right = other.params[key];
      if (Array.isArray(left) && Array.isArray(right)) {
        return left.length === right.length && left.every((value, i) => Object.is(value, right[i]));
      }
      return Object.is(left, right);
    });
  });
  if (!nodesEqual) return false;
  return a.edges.every((edge, index) => {
    const other = b.edges[index];
    return (
      edge === other ||
      (edge.id === other.id &&
        edge.from === other.from &&
        edge.fromPort === other.fromPort &&
        edge.to === other.to &&
        edge.toPort === other.toPort)
    );
  });
}

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case "do": {
      const next = patchReducer(state.present, action.action);
      if (next === state.present) return state;
      if (action.record && action.group) {
        const group =
          state.group?.token === action.group
            ? state.group
            : {
                token: action.group,
                past: state.past,
                present: state.present,
                future: state.future,
              };
        if (sameGraph(next, group.present)) {
          return { past: group.past, present: group.present, future: group.future, group };
        }
        return {
          past: [...group.past, group.present].slice(-LIMIT),
          present: next,
          future: [],
          group,
        };
      }
      return {
        past: action.record ? [...state.past, state.present].slice(-LIMIT) : state.past,
        present: next,
        future: [],
        group: null,
      };
    }
    case "undo": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, LIMIT),
        group: null,
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return {
        past: [...state.past, state.present].slice(-LIMIT),
        present: next,
        future: rest,
        group: null,
      };
    }
  }
}

export interface PatchHistory {
  graph: Graph;
  canUndo: boolean;
  canRedo: boolean;
  /** Apply an action and record it for undo. */
  dispatch: (action: PatchAction) => void;
  /** Consecutive actions with the same gesture token share one undo step. */
  dispatchGrouped: (action: PatchAction, group: symbol) => void;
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
    group: null,
  });

  const dispatch = useCallback(
    (action: PatchAction) => rawDispatch({ type: "do", action, record: true }),
    [],
  );
  const dispatchGrouped = useCallback(
    (action: PatchAction, group: symbol) =>
      rawDispatch({ type: "do", action, record: true, group }),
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
      dispatchGrouped,
      applyTransient,
      undo,
      redo,
      reset,
      snapshot,
      undoLabel: snapshot.entries.find((entry) => entry.direction === "past")?.label ?? null,
      redoLabel: snapshot.entries.find((entry) => entry.direction === "future")?.label ?? null,
    };
  }, [state, dispatch, dispatchGrouped, applyTransient, undo, redo, reset]);
}
