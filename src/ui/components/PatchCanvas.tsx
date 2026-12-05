import {
  useCallback,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { SPECS, portY, type Params, type PortType } from "../../graph/spec";
import { checkConnection } from "../../graph/queries";
import type { Graph, NodeData, PortRef, View } from "../../graph/types";
import { cablePath, screenToWorld } from "../lib/viewport";
import { layout, portDash } from "../tokens";
import { Cable } from "./Cable";
import { NodeView, type PortDirection } from "./NodeView";

export interface PatchCanvasProps {
  graph: Graph;
  view: View;
  containerRef: RefObject<HTMLDivElement | null>;
  onViewChange: (view: View) => void;
  onMove: (id: string, x: number, y: number) => void;
  onParams: (id: string, patch: Params) => void;
  onRemove: (id: string) => void;
  onConnect: (from: PortRef, to: PortRef) => void;
  onDisconnect: (edgeId: string) => void;
  onZoomBy: (factor: number) => void;
  onFit: () => void;
}

interface WireDrag {
  from: PortRef;
  type: PortType;
  x: number;
  y: number;
}

const portPosition = (node: NodeData, direction: PortDirection, index: number) => ({
  x: direction === "out" ? node.x + SPECS[node.type].width : node.x,
  y: node.y + 1 + portY(index),
});

/**
 * Infinite patch surface: panning, zooming, node dragging and cable wiring.
 *
 * Pointer handling is attached to `window` while dragging rather than using
 * SVG/DOM event bubbling, which makes drags survive fast pointer movement and
 * keeps the logic identical for mouse, pen and touch.
 */
export function PatchCanvas({
  graph,
  view,
  containerRef,
  onViewChange,
  onMove,
  onParams,
  onRemove,
  onConnect,
  onDisconnect,
  onZoomBy,
  onFit,
}: PatchCanvasProps) {
  const [wire, setWire] = useState<WireDrag | null>(null);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);

  const pointerToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current;
      if (!container) return { x: 0, y: 0 };
      const rect = container.getBoundingClientRect();
      return screenToWorld(view, { x: clientX - rect.left, y: clientY - rect.top });
    },
    [containerRef, view],
  );

  /* ── panning ── */
  const handleBackgroundPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    const originX = event.clientX;
    const originY = event.clientY;
    const start = view;
    const move = (moveEvent: PointerEvent) =>
      onViewChange({
        ...start,
        x: start.x + moveEvent.clientX - originX,
        y: start.y + moveEvent.clientY - originY,
      });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ── node dragging ── */
  const handleHeaderPointerDown = useCallback(
    (event: ReactPointerEvent, node: NodeData) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const originX = event.clientX;
      const originY = event.clientY;
      const startX = node.x;
      const startY = node.y;
      const zoom = view.z;
      const move = (moveEvent: PointerEvent) =>
        onMove(
          node.id,
          startX + (moveEvent.clientX - originX) / zoom,
          startY + (moveEvent.clientY - originY) / zoom,
        );
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [onMove, view.z],
  );

  /* ── wiring ── */
  const handlePortPointerDown = useCallback(
    (event: ReactPointerEvent, node: NodeData, direction: PortDirection, index: number) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();

      let from: PortRef = { node: node.id, port: index, dir: direction };
      if (direction === "in") {
        // Dragging from a connected input detaches the existing cable instead.
        const existing = [...graph.edges]
          .reverse()
          .find((e) => e.to === node.id && e.toPort === index);
        if (existing) {
          onDisconnect(existing.id);
          from = { node: existing.from, port: existing.fromPort, dir: "out" };
        }
      }

      const fromNode = nodeMap.get(from.node);
      if (!fromNode) return;
      const fromSpec = SPECS[fromNode.type];
      const type = (from.dir === "out" ? fromSpec.outputs[from.port] : fromSpec.inputs[from.port])
        .type;

      setWire({ from, type, ...pointerToWorld(event.clientX, event.clientY) });

      const move = (moveEvent: PointerEvent) =>
        setWire((current) =>
          current
            ? { ...current, ...pointerToWorld(moveEvent.clientX, moveEvent.clientY) }
            : current,
        );
      const up = (upEvent: PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setWire(null);
        const target = (
          document.elementFromPoint(upEvent.clientX, upEvent.clientY) as HTMLElement | null
        )?.closest<HTMLElement>("[data-port]");
        if (!target) return;
        onConnect(from, {
          node: target.dataset.node ?? "",
          port: Number(target.dataset.index),
          dir: target.dataset.direction as PortDirection,
        });
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [graph.edges, nodeMap, onConnect, onDisconnect, pointerToWorld],
  );

  /* ── compatible-port highlighting ── */
  const hotMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!wire) return map;
    const direction: PortDirection = wire.from.dir === "out" ? "in" : "out";
    for (const node of graph.nodes) {
      const spec = SPECS[node.type];
      const ports = direction === "in" ? spec.inputs : spec.outputs;
      let flags = "";
      ports.forEach((_, index) => {
        if (checkConnection(graph, wire.from, { node: node.id, port: index, dir: direction }).ok) {
          flags += `${direction === "in" ? "i" : "o"}${index};`;
        }
      });
      if (flags) map.set(node.id, flags);
    }
    return map;
  }, [wire, graph]);

  /* ── connection flags per node ── */
  const connections = useMemo(() => {
    const map = new Map<string, { in: string[]; out: string[] }>();
    for (const node of graph.nodes) {
      const spec = SPECS[node.type];
      map.set(node.id, { in: spec.inputs.map(() => "0"), out: spec.outputs.map(() => "0") });
    }
    for (const edge of graph.edges) {
      const source = map.get(edge.from);
      const target = map.get(edge.to);
      if (source) source.out[edge.fromPort] = "1";
      if (target) target.in[edge.toPort] = "1";
    }
    return map;
  }, [graph]);

  const draggedCable = useMemo(() => {
    if (!wire) return null;
    const node = nodeMap.get(wire.from.node);
    if (!node) return null;
    const anchor = portPosition(node, wire.from.dir, wire.from.port);
    return {
      type: wire.type,
      d:
        wire.from.dir === "out"
          ? cablePath(anchor, { x: wire.x, y: wire.y })
          : cablePath({ x: wire.x, y: wire.y }, anchor),
    };
  }, [wire, nodeMap]);

  return (
    <div
      ref={containerRef}
      data-bg
      className="relative h-full w-full touch-none overflow-hidden"
      style={{
        backgroundImage: "radial-gradient(circle, #24242b 1px, transparent 1.2px)",
        backgroundSize: `${layout.gridStep * view.z}px ${layout.gridStep * view.z}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
        cursor: wire ? "crosshair" : undefined,
      }}
      onPointerDown={handleBackgroundPointerDown}
    >
      <div
        className="absolute left-0 top-0"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
          transformOrigin: "0 0",
        }}
      >
        <svg
          className="pointer-events-none absolute left-0 top-0 overflow-visible"
          width="1"
          height="1"
          aria-hidden="true"
        >
          {graph.edges.map((edge) => {
            const source = nodeMap.get(edge.from);
            const target = nodeMap.get(edge.to);
            if (!source || !target) return null;
            const from = portPosition(source, "out", edge.fromPort);
            const to = portPosition(target, "in", edge.toPort);
            return (
              <Cable
                key={edge.id}
                d={cablePath(from, to)}
                type={SPECS[source.type].outputs[edge.fromPort].type}
                sourceNodeId={edge.from}
              />
            );
          })}
          {draggedCable && (
            <path
              d={draggedCable.d}
              fill="none"
              stroke="#ffffff"
              strokeWidth={1.2}
              strokeDasharray={portDash[draggedCable.type] ?? "none"}
            />
          )}
        </svg>

        {graph.nodes.map((node) => {
          const flags = connections.get(node.id);
          if (!flags) return null;
          return (
            <NodeView
              key={node.id}
              node={node}
              connectedIn={flags.in.join("")}
              connectedOut={flags.out.join("")}
              hot={hotMap.get(node.id) ?? ""}
              onHeaderPointerDown={handleHeaderPointerDown}
              onPortPointerDown={handlePortPointerDown}
              onParamsChange={onParams}
              onRemove={onRemove}
            />
          );
        })}
      </div>

      <div className="absolute bottom-3 right-3 flex items-center border border-[#2a2a31] bg-[#0b0b0e] text-[10px] text-[#8a8a93]">
        <button
          type="button"
          aria-label="Уменьшить"
          className="h-6 w-6 hover:bg-white hover:text-black"
          onClick={() => onZoomBy(1 / 1.2)}
        >
          −
        </button>
        <span className="w-11 select-none text-center tabular-nums text-[#cfcfd6]">
          {Math.round(view.z * 100)}%
        </span>
        <button
          type="button"
          aria-label="Увеличить"
          className="h-6 w-6 hover:bg-white hover:text-black"
          onClick={() => onZoomBy(1.2)}
        >
          +
        </button>
        <button
          type="button"
          className="h-6 border-l border-[#2a2a31] px-2.5 uppercase tracking-[0.18em] hover:bg-white hover:text-black"
          onClick={onFit}
        >
          Вписать
        </button>
      </div>
    </div>
  );
}
