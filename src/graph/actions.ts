/**
 * Patch reducer — a thin, fully-typed action layer over the pure mutations.
 *
 * Keeping this as a reducer (instead of ad-hoc `setGraph` callbacks) gives us
 * undo/redo for free, and makes every interaction replayable in tests.
 */
import type { NodeType } from "../core/schema";
import type { Params } from "./specTypes";
import type { Graph, NodeData, PortRef } from "./types";
import {
  addNode,
  connect,
  createNode,
  disconnect,
  disconnectInput,
  moveNode,
  moveNodes,
  patchParams,
  removeNode,
  removeNodes,
  rewire,
} from "./mutations";

export type PatchAction =
  | { type: "graph/load"; graph: Graph }
  | { type: "node/add"; node: NodeData }
  | { type: "node/addAt"; nodeType: NodeType; x: number; y: number }
  | { type: "node/remove"; id: string }
  | { type: "node/moveMany"; moves: readonly { id: string; x: number; y: number }[] }
  | { type: "node/removeMany"; ids: readonly string[] }
  | { type: "node/move"; id: string; x: number; y: number }
  | { type: "node/params"; id: string; patch: Params }
  | { type: "edge/connect"; from: PortRef; to: PortRef }
  | { type: "edge/rewire"; id: string; to: PortRef }
  | { type: "edge/disconnect"; id: string }
  | { type: "edge/disconnectInput"; node: string; port: number };

export function patchReducer(graph: Graph, action: PatchAction): Graph {
  switch (action.type) {
    case "graph/load":
      return action.graph;
    case "node/add":
      return addNode(graph, action.node);
    case "node/addAt":
      return addNode(graph, createNode(action.nodeType, action.x, action.y));
    case "node/remove":
      return removeNode(graph, action.id);
    case "node/moveMany":
      return moveNodes(graph, action.moves);
    case "node/removeMany":
      return removeNodes(graph, action.ids);
    case "node/move":
      return moveNode(graph, action.id, action.x, action.y);
    case "node/params":
      return patchParams(graph, action.id, action.patch);
    case "edge/connect":
      return connect(graph, action.from, action.to);
    case "edge/rewire":
      return rewire(graph, action.id, action.to);
    case "edge/disconnect":
      return disconnect(graph, action.id);
    case "edge/disconnectInput":
      return disconnectInput(graph, action.node, action.port);
  }
}
