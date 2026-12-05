import type { NodeType, Params } from "./spec";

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
