import { SPECS, nodeHeight } from "../graph/spec";
import type { NodeData, View } from "../graph/types";

export function fitView(nodes: NodeData[], w: number, h: number): View {
  if (nodes.length === 0 || w <= 0 || h <= 0) return { x: 0, y: 0, z: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    const s = SPECS[n.type];
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + s.width);
    maxY = Math.max(maxY, n.y + nodeHeight(s));
  }
  const pad = 36;
  const bw = maxX - minX;
  const bh = maxY - minY;
  const z = Math.min(1, Math.max(0.3, Math.min((w - pad * 2) / bw, (h - pad * 2) / bh)));
  return { z, x: (w - bw * z) / 2 - minX * z, y: (h - bh * z) / 2 - minY * z };
}
