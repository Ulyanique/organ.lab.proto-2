import { memo } from "react";
import type { Graph } from "../../graph/types";

interface PatchThumbnailProps {
  graph: Graph;
  width?: number;
  height?: number;
  /** Accessible description; the thumbnail is decorative for screen readers otherwise. */
  label?: string;
}

const PADDING = 4;
const NODE_DOT = 2.4;

/**
 * Tiny schematic of a patch: nodes as dots, cables as lines.
 *
 * Deliberately not a miniature `PatchCanvas`: that would drag ports, cables,
 * memoised node views and pointer handlers into a 56 px preview. A few dots in
 * an SVG communicate "which patch is this" for a fraction of the cost and work
 * identically in tests.
 */
function PatchThumbnailImpl({ graph, width = 72, height = 44, label }: PatchThumbnailProps) {
  if (graph.nodes.length === 0) return null;

  const xs = graph.nodes.map((node) => node.x);
  const ys = graph.nodes.map((node) => node.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(Math.max(...xs) - minX, 1);
  const spanY = Math.max(Math.max(...ys) - minY, 1);
  const scaleX = (width - PADDING * 2) / spanX;
  const scaleY = (height - PADDING * 2) / spanY;
  const project = (x: number, y: number) => ({
    x: PADDING + (x - minX) * scaleX,
    y: PADDING + (y - minY) * scaleY,
  });

  const positions = new Map(graph.nodes.map((node) => [node.id, project(node.x, node.y)]));

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label ?? "Схема патча"}
      data-thumbnail=""
    >
      {graph.edges.map((edge) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        return (
          <line
            key={edge.id}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke="#3a3a44"
            strokeWidth={0.7}
          />
        );
      })}
      {graph.nodes.map((node) => {
        const point = positions.get(node.id)!;
        return (
          <circle
            key={node.id}
            cx={point.x}
            cy={point.y}
            r={NODE_DOT}
            fill={node.type === "output" ? "#ffffff" : "#8f8f9c"}
          />
        );
      })}
    </svg>
  );
}

export const PatchThumbnail = memo(PatchThumbnailImpl);
