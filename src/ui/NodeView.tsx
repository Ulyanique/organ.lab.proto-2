import { memo, useRef, type PointerEvent as RPointerEvent } from "react";
import {
  HEADER_H,
  PORT_PAD,
  ROW_H,
  SPECTRUM_H,
  SPECS,
  portY,
  type ParamValue,
  type Params,
  type PortType,
} from "../graph/spec";
import type { NodeData } from "../graph/types";
import { engine } from "../audio/engine";
import { Choice, Drawbars, Slider } from "./controls";
import { Spectrum } from "./Spectrum";
import { useFrame } from "./ticker";

export type Dir = "in" | "out";

interface Props {
  node: NodeData;
  connIn: string;
  connOut: string;
  hot: string;
  onHeaderDown: (e: RPointerEvent, node: NodeData) => void;
  onPortDown: (e: RPointerEvent, node: NodeData, dir: Dir, idx: number) => void;
  onParams: (id: string, patch: Params) => void;
  onRemove: (id: string) => void;
}

function Dot({ id }: { id: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    if (ref.current) ref.current.style.opacity = String(0.16 + 0.84 * engine.level(id));
  });
  return <span ref={ref} className="block h-[6px] w-[6px] bg-white" style={{ opacity: 0.16 }} />;
}

function Shape({ type, filled, hot }: { type: PortType; filled: boolean; hot: boolean }) {
  const color = hot ? "#ffffff" : filled ? "#d8d8de" : "#8a8a93";
  const bg = filled || hot ? (hot && !filled ? "#3a3a42" : "#d8d8de") : "#0d0d10";
  const base = "block border transition-colors";
  const style = { borderColor: color, background: bg };
  switch (type) {
    case "clock":
      return <span className={base} style={{ ...style, width: 8, height: 8, transform: "rotate(45deg)" }} />;
    case "ctx":
      return <span className={base} style={{ ...style, width: 9, height: 9 }} />;
    case "note":
      return <span className={base} style={{ ...style, width: 9, height: 9, borderRadius: 9 }} />;
    case "audio":
      return (
        <span
          className={base}
          style={{ ...style, width: 11, height: 11, borderRadius: 11, boxShadow: filled ? "none" : "inset 0 0 0 2px #0d0d10" }}
        />
      );
  }
}

function PortHit({
  node,
  dir,
  idx,
  type,
  name,
  connected,
  hot,
  onPortDown,
}: {
  node: NodeData;
  dir: Dir;
  idx: number;
  type: PortType;
  name: string;
  connected: boolean;
  hot: boolean;
  onPortDown: Props["onPortDown"];
}) {
  return (
    <div
      data-port
      data-node={node.id}
      data-dir={dir}
      data-idx={idx}
      title={name}
      className="absolute flex h-[20px] w-[20px] cursor-crosshair items-center justify-center"
      style={{ top: portY(idx) - 10, [dir === "in" ? "left" : "right"]: -11 }}
      onPointerDown={(e) => onPortDown(e, node, dir, idx)}
    >
      <Shape type={type} filled={connected} hot={hot} />
    </div>
  );
}

function NodeViewImpl({ node, connIn, connOut, hot, onHeaderDown, onPortDown, onParams, onRemove }: Props) {
  const spec = SPECS[node.type];
  const rows = Math.max(spec.inputs.length, spec.outputs.length);

  return (
    <div
      className="absolute border border-[#2a2a31] bg-[#0d0d10] shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
      style={{ left: node.x, top: node.y, width: spec.width }}
    >
      <div
        className="flex cursor-grab touch-none select-none items-center gap-2.5 border-b border-[#2a2a31] px-3 active:cursor-grabbing"
        style={{ height: HEADER_H }}
        onPointerDown={(e) => onHeaderDown(e, node)}
      >
        <Dot id={node.id} />
        <span className="text-[10px] font-medium uppercase tracking-[0.24em] text-[#e6e6ea]">{spec.title}</span>
        <button
          className="ml-auto px-1 text-[13px] leading-none text-[#55555e] hover:text-white"
          title="Удалить узел"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onRemove(node.id)}
        >
          ×
        </button>
      </div>

      {rows > 0 && (
        <div className="relative select-none" style={{ height: rows * ROW_H + PORT_PAD * 2 }}>
          {spec.inputs.map((p, i) => (
            <div
              key={`i${i}`}
              className="absolute left-3.5 text-[10px] text-[#6e6e77]"
              style={{ top: PORT_PAD + i * ROW_H, lineHeight: `${ROW_H}px` }}
            >
              {p.name}
            </div>
          ))}
          {spec.outputs.map((p, i) => (
            <div
              key={`o${i}`}
              className="absolute right-3.5 text-[10px] text-[#6e6e77]"
              style={{ top: PORT_PAD + i * ROW_H, lineHeight: `${ROW_H}px` }}
            >
              {p.name}
            </div>
          ))}
        </div>
      )}

      {spec.inputs.map((p, i) => (
        <PortHit
          key={`pi${i}`}
          node={node}
          dir="in"
          idx={i}
          type={p.type}
          name={p.name}
          connected={connIn[i] === "1"}
          hot={hot.includes(`i${i};`)}
          onPortDown={onPortDown}
        />
      ))}
      {spec.outputs.map((p, i) => (
        <PortHit
          key={`po${i}`}
          node={node}
          dir="out"
          idx={i}
          type={p.type}
          name={p.name}
          connected={connOut[i] === "1"}
          hot={hot.includes(`o${i};`)}
          onPortDown={onPortDown}
        />
      ))}

      <div className="px-3.5 py-1.5">
        {spec.params.map((p) => {
          const v = node.params[p.key] as ParamValue;
          if (p.kind === "slider") {
            return (
              <Slider
                key={p.key}
                spec={p}
                value={v as number}
                onChange={(nv) => onParams(node.id, { [p.key]: nv })}
              />
            );
          }
          if (p.kind === "choice") {
            return (
              <Choice
                key={p.key}
                spec={p}
                value={v as number}
                onChange={(i) => onParams(node.id, { [p.key]: i, ...(p.apply?.(i) ?? {}) })}
              />
            );
          }
          return (
            <Drawbars
              key={p.key}
              value={v as number[]}
              onChange={(b) => onParams(node.id, { [p.key]: b, ...(p.touch ?? {}) })}
            />
          );
        })}
        {spec.extra === "spectrum" && (
          <div className="pt-1.5">
            <Spectrum height={SPECTRUM_H} />
          </div>
        )}
      </div>
    </div>
  );
}

export const NodeView = memo(NodeViewImpl);
