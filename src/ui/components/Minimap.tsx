import { useMemo } from "react";
import { SPECS, nodeHeight } from "../../graph/spec";
import type { Graph, View } from "../../graph/types";
import { layout } from "../tokens";

interface MinimapProps {
  graph: Graph;
  view: View;
  /** Container size in screen pixels. */
  size: { width: number; height: number };
  onNavigate: (center: { x: number; y: number }) => void;
}

const WIDTH = 148;
const HEIGHT = 96;
const PAD = 6;

/**
 * Overview of the whole patch with the current camera rectangle.
 *
 * Renders only rectangles (no text, no hooks per node) so it stays cheap on large
 * patches; clicking or dragging inside it recentres the camera.
 */
export function Minimap({ graph, view, size, onNavigate }: MinimapProps) {
  const bounds = useMemo(() => {
    if (graph.nodes.length === 0) {
      return { x: 0, y: 0, width: 1, height: 1, empty: true };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of graph.nodes) {
      const spec = SPECS[node.type];
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + spec.width);
      maxY = Math.max(maxY, node.y + nodeHeight(spec));
    }
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
      empty: false,
    };
  }, [graph.nodes]);

  // Uniform scale that fits the patch into the minimap, with padding.
  const scale = Math.min((WIDTH - PAD * 2) / bounds.width, (HEIGHT - PAD * 2) / bounds.height);
  const offsetX = PAD + (WIDTH - PAD * 2 - bounds.width * scale) / 2;
  const offsetY = PAD + (HEIGHT - PAD * 2 - bounds.height * scale) / 2;
  const project = (x: number, y: number) => ({
    x: offsetX + (x - bounds.x) * scale,
    y: offsetY + (y - bounds.y) * scale,
  });

  // Visible world rectangle = screen size / zoom, offset by the pan origin.
  const visible = {
    x: -view.x / view.z,
    y: -view.y / view.z,
    width: size.width / view.z,
    height: size.height / view.z,
  };
  const visibleOrigin = project(visible.x, visible.y);
  const visibleSize = {
    width: Math.max(2, visible.width * scale),
    height: Math.max(2, visible.height * scale),
  };

  const navigate = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const world = {
      x: bounds.x + (event.clientX - rect.left - offsetX) / scale,
      y: bounds.y + (event.clientY - rect.top - offsetY) / scale,
    };
    onNavigate(world);
  };

  return (
    <svg
      width={WIDTH}
      height={HEIGHT}
      role="img"
      aria-label="Миникарта патча"
      className="cursor-pointer touch-none border border-[#2a2a31] bg-[#0b0b0e]/95"
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        navigate(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) navigate(event);
      }}
    >
      {graph.nodes.map((node) => {
        const spec = SPECS[node.type];
        const point = project(node.x, node.y);
        return (
          <rect
            key={node.id}
            x={point.x}
            y={point.y}
            width={Math.max(1.5, spec.width * scale)}
            height={Math.max(1.5, nodeHeight(spec) * scale)}
            fill="#4a4a55"
            stroke="#8a8a93"
            strokeWidth={0.5}
            rx={1}
          />
        );
      })}
      <rect
        x={visibleOrigin.x}
        y={visibleOrigin.y}
        width={visibleSize.width}
        height={visibleSize.height}
        fill="none"
        stroke="#ffffff"
        strokeWidth={1}
        strokeDasharray={`${layout.gridStep > 0 ? 2 : 2}`}
        opacity={0.85}
      />
    </svg>
  );
}
