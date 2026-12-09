import { memo, type PointerEvent as ReactPointerEvent } from "react";
import {
  CONTROL_GAP,
  HEADER_H,
  PORT_PAD,
  ROW_H,
  SPECTRUM_H,
  SPECS,
  portY,
  type Params,
  type PortType,
} from "../../graph/spec";
import type { NodeData } from "../../graph/types";
import { ActivityDot } from "./ActivityDot";
import { PortShape } from "./PortShape";
import { Spectrum } from "./Spectrum";
import { Choice, Drawbars, Slider } from "./controls";

export type PortDirection = "in" | "out";

export interface NodeViewProps {
  node: NodeData;
  /** "1"/"0" flags per input index. */
  connectedIn: string;
  connectedOut: string;
  /** Semicolon list of compatible ports highlighted during a drag. */
  hot: string;
  onHeaderPointerDown: (event: ReactPointerEvent, node: NodeData) => void;
  onPortPointerDown: (
    event: ReactPointerEvent,
    node: NodeData,
    direction: PortDirection,
    index: number,
  ) => void;
  onParamsChange: (id: string, patch: Params, group?: symbol) => void;
  onRemove: (id: string) => void;
  /** Part of the current multi-selection (draws a ring). */
  selected?: boolean;
  /** Primary selection: the node keyboard commands act on. */
  focused?: boolean;
}

interface PortHitProps {
  node: NodeData;
  direction: PortDirection;
  index: number;
  type: PortType;
  name: string;
  connected: boolean;
  hot: boolean;
  onPointerDown: NodeViewProps["onPortPointerDown"];
}

function PortHit({
  node,
  direction,
  index,
  type,
  name,
  connected,
  hot,
  onPointerDown,
}: PortHitProps) {
  return (
    <div
      data-port
      data-node={node.id}
      data-direction={direction}
      data-index={index}
      role="button"
      aria-label={`${name} (${direction === "in" ? "вход" : "выход"})`}
      title={name}
      className="absolute flex h-[20px] w-[20px] cursor-crosshair items-center justify-center"
      style={{ top: portY(index) - 10, [direction === "in" ? "left" : "right"]: -11 }}
      onPointerDown={(event) => onPointerDown(event, node, direction, index)}
    >
      <PortShape type={type} filled={connected} hot={hot} />
    </div>
  );
}

function NodeViewImpl({
  node,
  connectedIn,
  connectedOut,
  hot,
  onHeaderPointerDown,
  onPortPointerDown,
  onParamsChange,
  onRemove,
  selected = false,
  focused = false,
}: NodeViewProps) {
  const spec = SPECS[node.type];
  const rows = Math.max(spec.inputs.length, spec.outputs.length);

  return (
    <div
      className={`absolute border bg-[#0d0d10] shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${
        focused ? "border-white" : selected ? "border-[#8a8a93]" : "border-[#2a2a31]"
      }`}
      style={{ left: node.x, top: node.y, width: spec.width }}
      data-node-id={node.id}
      data-selected={selected ? "1" : undefined}
      data-focused={focused ? "1" : undefined}
    >
      <div
        className="flex cursor-grab touch-none select-none items-center gap-2.5 border-b border-[#2a2a31] px-3 active:cursor-grabbing"
        style={{ height: HEADER_H }}
        onPointerDown={(event) => onHeaderPointerDown(event, node)}
      >
        <ActivityDot nodeId={node.id} />
        <span className="text-[10px] font-medium uppercase tracking-[0.24em] text-[#e6e6ea]">
          {spec.title}
        </span>
        <button
          type="button"
          className="ml-auto px-1 text-[13px] leading-none text-[#55555e] hover:text-white"
          title="Удалить узел"
          aria-label={`Удалить узел ${spec.title}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onRemove(node.id)}
        >
          ×
        </button>
      </div>

      {rows > 0 && (
        <div className="relative select-none" style={{ height: rows * ROW_H + PORT_PAD * 2 }}>
          {spec.inputs.map((port, index) => (
            <div
              key={`in-${index}`}
              className="absolute left-3.5 text-[10px] text-[#9a9aa4]"
              style={{ top: PORT_PAD + index * ROW_H, lineHeight: `${ROW_H}px` }}
            >
              {port.name}
            </div>
          ))}
          {spec.outputs.map((port, index) => (
            <div
              key={`out-${index}`}
              className="absolute right-3.5 text-[10px] text-[#9a9aa4]"
              style={{ top: PORT_PAD + index * ROW_H, lineHeight: `${ROW_H}px` }}
            >
              {port.name}
            </div>
          ))}
        </div>
      )}

      {spec.inputs.map((port, index) => (
        <PortHit
          key={`hit-in-${index}`}
          node={node}
          direction="in"
          index={index}
          type={port.type}
          name={port.name}
          connected={connectedIn[index] === "1"}
          hot={hot.includes(`i${index};`)}
          onPointerDown={onPortPointerDown}
        />
      ))}
      {spec.outputs.map((port, index) => (
        <PortHit
          key={`hit-out-${index}`}
          node={node}
          direction="out"
          index={index}
          type={port.type}
          name={port.name}
          connected={connectedOut[index] === "1"}
          hot={hot.includes(`o${index};`)}
          onPointerDown={onPortPointerDown}
        />
      ))}

      <div className="px-3.5 py-1.5" style={{ display: "grid", gap: CONTROL_GAP }}>
        {spec.params.map((param) => {
          const value = node.params[param.key];
          if (param.kind === "slider") {
            return (
              <Slider
                key={param.key}
                spec={param}
                value={typeof value === "number" ? value : param.def}
                onChange={(next, group) => onParamsChange(node.id, { [param.key]: next }, group)}
              />
            );
          }
          if (param.kind === "choice") {
            return (
              <Choice
                key={param.key}
                spec={param}
                value={value as number}
                onChange={(index) =>
                  onParamsChange(node.id, { [param.key]: index, ...(param.apply?.(index) ?? {}) })
                }
              />
            );
          }
          return (
            <Drawbars
              key={param.key}
              value={value as number[]}
              onChange={(bars, group) =>
                onParamsChange(node.id, { [param.key]: bars, ...(param.touch ?? {}) }, group)
              }
            />
          );
        })}
        {spec.extra && (
          <Spectrum
            nodeId={node.id}
            mode={spec.extra}
            height={SPECTRUM_H}
            connected={connectedIn[0] === "1"}
            speed={typeof node.params.speed === "number" ? node.params.speed : 30}
            onSpeedChange={(speed, group) => onParamsChange(node.id, { speed }, group)}
          />
        )}
      </div>
    </div>
  );
}

export const NodeView = memo(NodeViewImpl);
