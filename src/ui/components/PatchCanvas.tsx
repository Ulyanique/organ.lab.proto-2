import {
  useCallback,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { SPECS, nodeHeight, portY, type Params, type PortType } from "../../graph/spec";
import { checkConnection } from "../../graph/queries";
import type { Graph, NodeData, PortRef, View } from "../../graph/types";
import { boxFromDrag, has, idsInBox, shiftClick, type Selection } from "../lib/selection";
import { cablePath, screenToWorld, snapPoint } from "../lib/viewport";
import { layout, portDash } from "../tokens";
import { Cable } from "./Cable";
import { Minimap } from "./Minimap";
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
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Move several nodes in one undoable step. */
  onMoveMany: (moves: readonly { id: string; x: number; y: number }[]) => void;
  /** Container size in screen pixels (needed by the minimap). */
  size: { width: number; height: number };
  /** Recentre the camera on a world-space point. */
  onNavigate: (center: { x: number; y: number }) => void;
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
  selection,
  onSelect,
  onMoveMany,
  size,
  onNavigate,
}: PatchCanvasProps) {
  const [wire, setWire] = useState<WireDrag | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null,
  );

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

  /* ── background: pan, marquee or clear selection ── */
  const handleBackgroundPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.button !== 0) return;

    // Shift-drag draws a selection box instead of panning.
    if (event.shiftKey) {
      event.preventDefault();
      const origin = pointerToWorld(event.clientX, event.clientY);
      let moved = false;
      const move = (moveEvent: PointerEvent) => {
        const current = pointerToWorld(moveEvent.clientX, moveEvent.clientY);
        if (!moved && Math.abs(current.x - origin.x) < 3 && Math.abs(current.y - origin.y) < 3) {
          return;
        }
        moved = true;
        const box = boxFromDrag(origin, current);
        setMarquee({ x: box.x, y: box.y, w: box.width, h: box.height });
      };
      const up = (upEvent: PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setMarquee(null);
        if (!moved) {
          onSelect({ ids: [], primary: null });
          return;
        }
        const corner = pointerToWorld(upEvent.clientX, upEvent.clientY);
        const box = boxFromDrag(origin, corner);
        const boxes = graph.nodes.map((node) => {
          const spec = SPECS[node.type];
          return { id: node.id, x: node.x, y: node.y, width: spec.width, height: nodeHeight(spec) };
        });
        const ids = idsInBox(boxes, box);
        onSelect({ ids, primary: ids[0] ?? null });
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      return;
    }

    const originX = event.clientX;
    const originY = event.clientY;
    const start = view;
    let dragged = false;
    const move = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - originX;
      const dy = moveEvent.clientY - originY;
      if (!dragged && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      dragged = true;
      onViewChange({ ...start, x: start.x + dx, y: start.y + dy });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      // A plain click on empty canvas clears the selection.
      if (!dragged) onSelect({ ids: [], primary: null });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ── node dragging (single or whole selection) ── */
  const handleHeaderPointerDown = useCallback(
    (event: ReactPointerEvent, node: NodeData) => {
      if (event.button !== 0) return;
      event.preventDefault();

      // Click semantics: shift toggles, plain click selects one, already-selected
      // nodes keep the whole selection (so a group drag is possible).
      if (event.shiftKey || event.metaKey || event.ctrlKey) {
        const next = shiftClick(selection, node.id);
        onSelect(next);
        return;
      }
      let next = selection;
      if (!has(selection, node.id)) {
        next = { ids: [node.id], primary: node.id };
        onSelect(next);
      } else if (selection.primary !== node.id) {
        next = { ...selection, primary: node.id };
        onSelect(next);
      }

      const dragged = next.ids.length > 1 ? next.ids : [node.id];
      const starts = new Map(
        graph.nodes.filter((n) => dragged.includes(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]),
      );
      const originX = event.clientX;
      const originY = event.clientY;
      const zoom = view.z;
      let moved = false;
      const move = (moveEvent: PointerEvent) => {
        const dx = (moveEvent.clientX - originX) / zoom;
        const dy = (moveEvent.clientY - originY) / zoom;
        if (!moved && Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        moved = true;
        // Snapping is anchored to the grabbed node so a group keeps its internal
        // offsets while the whole selection aligns to the grid.
        const anchorStart = starts.get(node.id) ?? { x: node.x, y: node.y };
        const anchor = snapPoint({ x: anchorStart.x + dx, y: anchorStart.y + dy });
        const snapDx = anchor.x - anchorStart.x;
        const snapDy = anchor.y - anchorStart.y;
        const moves = [...starts.entries()].map(([id, start]) => ({
          id,
          x: start.x + snapDx,
          y: start.y + snapDy,
        }));
        if (moves.length === 1 && moves[0]) onMove(moves[0].id, moves[0].x, moves[0].y);
        else onMoveMany(moves);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [graph.nodes, onMove, onMoveMany, onSelect, selection, view.z],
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
                edgeId={edge.id}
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
              selected={has(selection, node.id)}
              focused={selection.primary === node.id}
              onHeaderPointerDown={handleHeaderPointerDown}
              onPortPointerDown={handlePortPointerDown}
              onParamsChange={onParams}
              onRemove={onRemove}
            />
          );
        })}

        {marquee && (
          <div
            data-marquee
            className="pointer-events-none absolute border border-white/70 bg-white/5"
            style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
          />
        )}
      </div>

      <div
        className="absolute left-3 top-3"
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <Minimap graph={graph} view={view} size={size} onNavigate={onNavigate} />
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
