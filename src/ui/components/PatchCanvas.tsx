import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { SPECS, nodeHeight, portY, type Params, type PortType } from "../../graph/spec";
import { checkConnection } from "../../graph/queries";
import type { Graph, NodeData, PortRef, View } from "../../graph/types";
import { boxFromDrag, has, idsInBox, shiftClick, type Selection } from "../lib/selection";
import { cablePath, screenToWorld, snapPoint } from "../lib/viewport";
import { layout, portDash } from "../tokens";
import { useLatest } from "../hooks/useLatest";
import { Cable } from "./Cable";
import { ContextMenu } from "./ContextMenu";
import { Minimap } from "./Minimap";
import { NodeView, type PortDirection } from "./NodeView";
import { canvasMenu, nodeMenu, edgeMenu, portMenu, type MenuRequest } from "../lib/menu";

export interface PatchCanvasProps {
  graph: Graph;
  view: View;
  containerRef: RefObject<HTMLDivElement | null>;
  onViewChange: (view: View) => void;
  onMove: (id: string, x: number, y: number, group: symbol) => void;
  onParams: (id: string, patch: Params, group?: symbol) => void;
  onRemove: (id: string) => void;
  onConnect: (from: PortRef, to: PortRef) => void;
  onRewire: (id: string, to: PortRef) => void;
  onDisconnect: (edgeId: string) => void;
  onZoomBy: (factor: number) => void;
  onFit: () => void;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Move several nodes in one undoable step. */
  onMoveMany: (moves: readonly { id: string; x: number; y: number }[], group: symbol) => void;
  /** Container size in screen pixels (needed by the minimap). */
  size: { width: number; height: number };
  /** Recentre the camera on a world-space point. */
  onNavigate: (center: { x: number; y: number }) => void;
  /** Runs an action id chosen in the context menu (shared with the palette). */
  onCommand?: (id: string, world?: { x: number; y: number }) => void;
  /** Availability flags for menu items. */
  menuFlags?: {
    hasClipboard: boolean;
    canUndo: boolean;
    canRedo: boolean;
  };
  /** Lets the viewport cancel a one-pointer pan before a pinch begins. */
  pinchStartRef?: RefObject<(() => void) | null>;
  pinchingRef?: RefObject<boolean>;
  /** Pointer kind, for hit-target sizing in the menu. */
  pointer?: "fine" | "coarse";
}

interface WireDrag {
  from: PortRef;
  type: PortType;
  edgeId?: string;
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
  onRewire,
  onDisconnect,
  onZoomBy,
  onFit,
  selection,
  onSelect,
  onMoveMany,
  size,
  onNavigate,
  onCommand,
  menuFlags = { hasClipboard: false, canUndo: false, canRedo: false },
  pinchStartRef,
  pinchingRef,
  pointer = "fine",
}: PatchCanvasProps) {
  const [wire, setWire] = useState<WireDrag | null>(null);
  const wireCleanup = useRef<(() => void) | null>(null);
  const dragCleanup = useRef<(() => void) | null>(null);
  const abortBackgroundDrag = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      wireCleanup.current?.();
      dragCleanup.current?.();
    },
    [],
  );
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

  // Stable handlers let unchanged NodeViews retain memoization across parameter
  // edits, while each gesture still snapshots the current graph and camera.
  const gestureState = useLatest({ graph, nodeMap, selection, pointerToWorld, zoom: view.z });

  // Only the pointer that began a drag may move, finish, or cancel it.
  const trackDrag = useCallback(
    (
      pointerId: number,
      onMove: (event: PointerEvent) => void,
      onEnd: (event: PointerEvent) => void,
      onCancel: () => void = () => {},
      background = false,
    ) => {
      const move = (event: PointerEvent) => {
        if (event.pointerId === pointerId) onMove(event);
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        dragCleanup.current = null;
        abortBackgroundDrag.current = null;
      };
      const up = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        cleanup();
        onEnd(event);
      };
      const cancel = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        cleanup();
        onCancel();
      };
      dragCleanup.current = cleanup;
      if (background) {
        abortBackgroundDrag.current = () => {
          cleanup();
          onCancel();
        };
      }
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
    },
    [],
  );

  /* ── background: pan, marquee or clear selection ── */
  const handleBackgroundPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      event.target !== event.currentTarget ||
      event.button !== 0 ||
      dragCleanup.current ||
      pinchingRef?.current
    )
      return;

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
      trackDrag(event.pointerId, move, up, () => setMarquee(null), true);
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
      // A plain click on empty canvas clears the selection.
      if (!dragged) onSelect({ ids: [], primary: null });
    };
    trackDrag(event.pointerId, move, up, undefined, true);
  };

  /* ── node dragging (single or whole selection) ── */
  const handleHeaderPointerDown = useCallback(
    (event: ReactPointerEvent, node: NodeData) => {
      if (event.button !== 0 || dragCleanup.current) return;
      const { graph, selection, zoom } = gestureState.current;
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
      const group = Symbol("node drag");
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
        if (moves.length === 1 && moves[0]) onMove(moves[0].id, moves[0].x, moves[0].y, group);
        else onMoveMany(moves, group);
      };
      trackDrag(event.pointerId, move, () => {});
    },
    [gestureState, onMove, onMoveMany, onSelect, trackDrag],
  );

  /* ── wiring ── */
  const handlePortPointerDown = useCallback(
    (event: ReactPointerEvent, node: NodeData, direction: PortDirection, index: number) => {
      if (event.button !== 0 || wireCleanup.current) return;
      event.stopPropagation();
      event.preventDefault();
      const pointerId = event.pointerId;
      const { graph, nodeMap, pointerToWorld } = gestureState.current;

      let from: PortRef = { node: node.id, port: index, dir: direction };
      let edgeId: string | undefined;
      if (direction === "in") {
        // Preview moving the last cable without changing the graph until drop.
        const existing = [...graph.edges]
          .reverse()
          .find((e) => e.to === node.id && e.toPort === index);
        if (existing) {
          edgeId = existing.id;
          from = { node: existing.from, port: existing.fromPort, dir: "out" };
        }
      }

      const fromNode = nodeMap.get(from.node);
      if (!fromNode) return;
      const fromSpec = SPECS[fromNode.type];
      const type = (from.dir === "out" ? fromSpec.outputs[from.port] : fromSpec.inputs[from.port])
        .type;

      setWire({ from, type, edgeId, ...pointerToWorld(event.clientX, event.clientY) });

      const move = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return;
        setWire((current) =>
          current
            ? { ...current, ...pointerToWorld(moveEvent.clientX, moveEvent.clientY) }
            : current,
        );
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        wireCleanup.current = null;
      };
      const cancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== pointerId) return;
        cleanup();
        setWire(null);
      };
      const up = (upEvent: PointerEvent) => {
        if (upEvent.pointerId !== pointerId) return;
        cleanup();
        setWire(null);
        const target = (
          document.elementFromPoint(upEvent.clientX, upEvent.clientY) as HTMLElement | null
        )?.closest<HTMLElement>("[data-port]");
        if (!target) {
          if (edgeId) onDisconnect(edgeId);
          return;
        }
        const to: PortRef = {
          node: target.dataset.node ?? "",
          port: Number(target.dataset.index),
          dir: target.dataset.direction as PortDirection,
        };
        if (edgeId) onRewire(edgeId, to);
        else onConnect(from, to);
      };
      wireCleanup.current = cleanup;
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
    },
    [gestureState, onConnect, onDisconnect, onRewire],
  );

  /* ── context menu ── */
  const [menu, setMenu] = useState<MenuRequest | null>(null);

  /** Resolve what sits under a point and open the menu for it. */
  const openMenuAt = useCallback(
    (clientX: number, clientY: number, origin: EventTarget | null) => {
      const element = origin instanceof HTMLElement ? origin : null;
      const port = element?.closest<HTMLElement>("[data-port]") ?? null;
      const nodeId = element?.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId;
      const edgeId =
        origin instanceof Element
          ? origin.closest<SVGElement>("[data-edge-id]")?.dataset.edgeId
          : undefined;

      // Right-clicking (or long-pressing) a node outside the selection selects it
      // first, so the menu always acts on the thing the user pointed at.
      if (nodeId && !has(selection, nodeId)) onSelect({ ids: [nodeId], primary: nodeId });

      setMenu({
        x: clientX,
        y: clientY,
        world: pointerToWorld(clientX, clientY),
        target: port
          ? { kind: "port", id: port.dataset.index ?? "0", name: "" }
          : nodeId
            ? { kind: "node", id: nodeId }
            : edgeId
              ? { kind: "edge", id: edgeId }
              : null,
      });
    },
    [onSelect, selection, pointerToWorld],
  );

  const openMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      // The browser's own menu (reload, save image) never applies to a patch surface.
      event.preventDefault();
      openMenuAt(event.clientX, event.clientY, event.target);
    },
    [openMenuAt],
  );

  /**
   * Long-press opens the menu on touch. A `contextmenu` event does fire on
   * Android but not reliably in iOS Safari (and not at all for a stylus held
   * still), so the gesture is implemented explicitly: 450 ms without movement,
   * cancelled by any travel or early release.
   */
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  const clearLongPress = useCallback(() => {
    if (longPress.current) {
      window.clearTimeout(longPress.current.timer);
      longPress.current = null;
    }
  }, []);
  useEffect(() => () => clearLongPress(), [clearLongPress]);
  useEffect(() => {
    const onBlur = () => {
      clearLongPress();
      wireCleanup.current?.();
      dragCleanup.current?.();
      setWire(null);
      setMarquee(null);
    };
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [clearLongPress]);
  useEffect(() => {
    if (!pinchStartRef) return;
    const abort = () => {
      abortBackgroundDrag.current?.();
      clearLongPress();
    };
    pinchStartRef.current = abort;
    return () => {
      if (pinchStartRef.current === abort) pinchStartRef.current = null;
    };
  }, [pinchStartRef, clearLongPress]);

  const startLongPress = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse") return; // right-click covers mice
      const { clientX, clientY, target } = event;
      clearLongPress();
      longPress.current = {
        x: clientX,
        y: clientY,
        timer: window.setTimeout(() => {
          longPress.current = null;
          openMenuAt(clientX, clientY, target);
        }, 450),
      };
    },
    [openMenuAt, clearLongPress],
  );

  const menuItems = useMemo(() => {
    if (!menu) return [];
    if (menu.target?.kind === "port") return portMenu({ direction: "in", type: "audio" });
    if (menu.target?.kind === "edge") {
      const edgeId = menu.target.id;
      const edge = graph.edges.find((candidate) => candidate.id === edgeId);
      const title = (id: string | undefined) => {
        const node = id ? nodeMap.get(id) : undefined;
        return node ? SPECS[node.type].title : undefined;
      };
      return edgeMenu({ from: title(edge?.from), to: title(edge?.to) });
    }
    if (menu.target?.kind === "node") {
      const node = nodeMap.get(menu.target.id);
      if (node) {
        return nodeMenu({
          node,
          selectionSize: Math.max(1, selection.ids.length),
          hasClipboard: menuFlags.hasClipboard,
        });
      }
    }
    return canvasMenu({ ...menuFlags, nodeCount: graph.nodes.length });
  }, [menu, nodeMap, selection.ids.length, menuFlags, graph.nodes.length, graph.edges]);

  /* ── compatible-port highlighting ── */
  const hotMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!wire) return map;
    const direction: PortDirection = wire.from.dir === "out" ? "in" : "out";
    const previewGraph = wire.edgeId
      ? { ...graph, edges: graph.edges.filter((edge) => edge.id !== wire.edgeId) }
      : graph;
    for (const node of graph.nodes) {
      const spec = SPECS[node.type];
      const ports = direction === "in" ? spec.inputs : spec.outputs;
      let flags = "";
      ports.forEach((_, index) => {
        if (
          checkConnection(previewGraph, wire.from, { node: node.id, port: index, dir: direction })
            .ok
        ) {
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
      onContextMenu={openMenu}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "mouse") return;
        startLongPress(event);
      }}
      onPointerMoveCapture={(event) => {
        const press = longPress.current;
        if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) {
          clearLongPress();
        }
      }}
      onPointerUpCapture={clearLongPress}
      onPointerCancelCapture={clearLongPress}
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
          {graph.edges
            .filter((edge) => edge.id !== wire?.edgeId)
            .map((edge) => {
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
        className="absolute bottom-3 right-3"
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <Minimap graph={graph} view={view} size={size} onNavigate={onNavigate} />
      </div>

      {menu && onCommand && (
        <ContextMenu
          key={`${menu.x}:${menu.y}:${menu.target?.kind ?? "canvas"}:${menu.target && "id" in menu.target ? menu.target.id : ""}`}
          request={menu}
          items={menuItems}
          pointer={pointer}
          onAction={(id) =>
            onCommand(id, !menu.target && id.startsWith("node-add:") ? menu.world : undefined)
          }
          onClose={() => setMenu(null)}
        />
      )}

      <div className="absolute bottom-3 left-3 flex items-center border border-[#2a2a31] bg-[#0b0b0e] text-[10px] text-[#8a8a93]">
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
