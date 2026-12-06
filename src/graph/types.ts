import type { NodeType } from "../core/schema";
import type { Params } from "./specTypes";

export interface NodeData {
  id: string;
  type: NodeType;
  x: number;
  y: number;
  params: Params;
}

export interface Edge {
  id: string;
  from: string;
  fromPort: number;
  to: string;
  toPort: number;
}

export interface Graph {
  nodes: NodeData[];
  edges: Edge[];
}

export interface View {
  x: number;
  y: number;
  z: number;
}

export interface PortRef {
  node: string;
  port: number;
  dir: "in" | "out";
}

export const EMPTY_GRAPH: Graph = Object.freeze({ nodes: [], edges: [] });
