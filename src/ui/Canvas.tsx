import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type RefObject } from "react";
import { SPECS, portY, type Params, type PortType } from "../graph/spec";
import type { Graph, NodeData, View } from "../graph/types";
import { canConnect, type PortRef } from "../graph/store";
import { engine } from "../audio/engine";
import { clamp } from "../audio/music";
import { NodeView, type Dir } from "./NodeView";
import { useFrame } from "./ticker";

const DASH: Record<PortType, string | undefined> = {
  audio: undefined,
  note: "6 3",
  ctx: "2 3",
  clock: "1 4",
};

interface Props {
  graph: Graph;
  view: View;
  setView: (v: View) => void;
  containerRef: RefObject<HTMLDivElement | null>;
  onMove: (id: string, x: number, y: number) => void;
  onParams: (id: string, patch: Params) => void;
  onRemove: (id: string) => void;
  onConnect: (a: PortRef, b: PortRef) => void;
  onDisconnect: (edgeId: string) => void;
  onFit: () => void;
}

interface WireDrag {
  from: PortRef;
  type: PortType;
  x: number;
  y: number;
}

function bez(x1: number, y1: number, x2: number, y2: number) {
  const dx = Math.max(50, Math.abs(x2 - x1) * 0.5);
  return `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
}

function Wire({ d, type, src }: { d: string; type: PortType; src: string }) {
  const ref = useRef<SVGPathElement>(null);
  useFrame(() => {
    if (ref.current) ref.current.style.strokeOpacity = String(0.28 + 0.72 * engine.level(src));
  });
  return (
    <path
      ref={ref}
      d={d}
      fill="none"
      stroke="#e0e0e6"
      strokeWidth={type === "audio" ? 1.4 : 1}
      strokeDasharray={DASH[type]}
      strokeOpacity={0.28}
    />
  );
}

export function Canvas({
  graph,
  view,
  setView,
  containerRef,
  onMove,
  onParams,
  onRemove,
  onConnect,
  onDisconnect,
  onFit,
}: Props) {
  const [wire, setWire] = useState<WireDrag | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const graphRef = useRef(graph);
  graphRef.current = graph;

  /* ── масштаб колесом ── */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const v = viewRef.current;
      const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      const z = clamp(v.z * f, 0.25, 1.6);
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const k = z / v.z;
      setView({ z, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k });
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, [containerRef, setView]);

  const zoomBy = (f: number) => {
    const el = containerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = viewRef.current;
    const z = clamp(v.z * f, 0.25, 1.6);
    const mx = r.width / 2;
    const my = r.height / 2;
    const k = z / v.z;
    setView({ z, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k });
  };

  /* ── панорамирование ── */
  const onBgDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const v0 = viewRef.current;
    const move = (ev: PointerEvent) => setView({ ...v0, x: v0.x + ev.clientX - sx, y: v0.y + ev.clientY - sy });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /* ── перетаскивание узла ── */
  const onHeaderDown = useCallback(
    (e: RPointerEvent, node: NodeData) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const sx = e.clientX;
      const sy = e.clientY;
      const z = viewRef.current.z;
      const x0 = node.x;
      const y0 = node.y;
      const move = (ev: PointerEvent) => onMove(node.id, x0 + (ev.clientX - sx) / z, y0 + (ev.clientY - sy) / z);
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [onMove],
  );

  /* ── соединения ── */
  const onPortDown = useCallback(
    (e: RPointerEvent, node: NodeData, dir: Dir, idx: number) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const g = graphRef.current;
      let from: PortRef = { node: node.id, port: idx, dir };
      if (dir === "in") {
        const existing = [...g.edges].reverse().find((ed) => ed.to === node.id && ed.toPort === idx);
        if (existing) {
          onDisconnect(existing.id);
          from = { node: existing.from, port: existing.fromPort, dir: "out" };
        }
      }
      const fromNode = g.nodes.find((n) => n.id === from.node)!;
      const fs = SPECS[fromNode.type];
      const type = (from.dir === "out" ? fs.outputs[from.port] : fs.inputs[from.port]).type;

      const toWorld = (cx: number, cy: number) => {
        const r = containerRef.current!.getBoundingClientRect();
        const v = viewRef.current;
        return { x: (cx - r.left - v.x) / v.z, y: (cy - r.top - v.y) / v.z };
      };

      setWire({ from, type, ...toWorld(e.clientX, e.clientY) });
      const move = (ev: PointerEvent) => setWire((w) => (w ? { ...w, ...toWorld(ev.clientX, ev.clientY) } : w));
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        setWire(null);
        const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>(
          "[data-port]",
        );
        if (el) {
          onConnect(from, { node: el.dataset.node!, port: Number(el.dataset.idx), dir: el.dataset.dir as Dir });
        }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [containerRef, onConnect, onDisconnect],
  );

  /* ── подсветка совместимых портов ── */
  const wireFrom = wire?.from;
  const hotMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!wireFrom) return map;
    for (const n of graph.nodes) {
      const s = SPECS[n.type];
      const dir: Dir = wireFrom.dir === "out" ? "in" : "out";
      const ports = dir === "in" ? s.inputs : s.outputs;
      let str = "";
      ports.forEach((_, i) => {
        if (canConnect(graph, wireFrom, { node: n.id, port: i, dir })) str += `${dir === "in" ? "i" : "o"}${i};`;
      });
      if (str) map.set(n.id, str);
    }
    return map;
  }, [wireFrom, graph]);

  /* ── геометрия ── */
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const portPos = (n: NodeData, dir: Dir, idx: number) => ({
    x: dir === "out" ? n.x + SPECS[n.type].width : n.x,
    y: n.y + 1 + portY(idx),
  });

  const conns = useMemo(() => {
    const m = new Map<string, { i: string[]; o: string[] }>();
    for (const n of graph.nodes) {
      const s = SPECS[n.type];
      m.set(n.id, { i: s.inputs.map(() => "0"), o: s.outputs.map(() => "0") });
    }
    for (const e of graph.edges) {
      const a = m.get(e.from);
      const b = m.get(e.to);
      if (a) a.o[e.fromPort] = "1";
      if (b) b.i[e.toPort] = "1";
    }
    return m;
  }, [graph]);

  let drag: { d: string; type: PortType } | null = null;
  if (wire) {
    const n = nodeMap.get(wire.from.node);
    if (n) {
      const p = portPos(n, wire.from.dir, wire.from.port);
      drag = {
        type: wire.type,
        d: wire.from.dir === "out" ? bez(p.x, p.y, wire.x, wire.y) : bez(wire.x, wire.y, p.x, p.y),
      };
    }
  }

  return (
    <div
      ref={containerRef}
      data-bg
      className="relative h-full w-full touch-none overflow-hidden"
      style={{
        backgroundImage: "radial-gradient(circle, #24242b 1px, transparent 1.2px)",
        backgroundSize: `${24 * view.z}px ${24 * view.z}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
        cursor: wire ? "crosshair" : undefined,
      }}
      onPointerDown={onBgDown}
    >
      <div
        className="absolute left-0 top-0"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, transformOrigin: "0 0" }}
      >
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
          {graph.edges.map((e) => {
            const a = nodeMap.get(e.from);
            const b = nodeMap.get(e.to);
            if (!a || !b) return null;
            const p1 = portPos(a, "out", e.fromPort);
            const p2 = portPos(b, "in", e.toPort);
            const type = SPECS[a.type].outputs[e.fromPort].type;
            return <Wire key={e.id} d={bez(p1.x, p1.y, p2.x, p2.y)} type={type} src={e.from} />;
          })}
          {drag && (
            <path
              d={drag.d}
              fill="none"
              stroke="#ffffff"
              strokeWidth={1.2}
              strokeDasharray={DASH[drag.type] ?? "none"}
            />
          )}
        </svg>

        {graph.nodes.map((n) => {
          const c = conns.get(n.id)!;
          return (
            <NodeView
              key={n.id}
              node={n}
              connIn={c.i.join("")}
              connOut={c.o.join("")}
              hot={hotMap.get(n.id) ?? ""}
              onHeaderDown={onHeaderDown}
              onPortDown={onPortDown}
              onParams={onParams}
              onRemove={onRemove}
            />
          );
        })}
      </div>

      <div className="absolute bottom-3 right-3 flex items-center border border-[#2a2a31] bg-[#0b0b0e] text-[10px] text-[#8a8a93]">
        <button className="h-6 w-6 hover:bg-white hover:text-black" onClick={() => zoomBy(1 / 1.2)}>
          −
        </button>
        <span className="w-11 select-none text-center tabular-nums text-[#cfcfd6]">{Math.round(view.z * 100)}%</span>
        <button className="h-6 w-6 hover:bg-white hover:text-black" onClick={() => zoomBy(1.2)}>
          +
        </button>
        <button
          className="h-6 border-l border-[#2a2a31] px-2.5 uppercase tracking-[0.18em] hover:bg-white hover:text-black"
          onClick={onFit}
        >
          Вписать
        </button>
      </div>
    </div>
  );
}
