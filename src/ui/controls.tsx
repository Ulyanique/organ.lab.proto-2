import { useRef } from "react";
import { FOOTAGES, type ChoiceSpec, type SliderSpec } from "../graph/spec";
import { clamp, mod } from "../audio/music";

export function Slider({
  spec,
  value,
  onChange,
}: {
  spec: SliderSpec;
  value: number;
  onChange: (v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const toNorm = (v: number) =>
    spec.log ? Math.log(v / spec.min) / Math.log(spec.max / spec.min) : (v - spec.min) / (spec.max - spec.min);

  const fromNorm = (n: number) => {
    let v = spec.log ? spec.min * Math.pow(spec.max / spec.min, n) : spec.min + n * (spec.max - spec.min);
    if (spec.step) v = Math.round((v - spec.min) / spec.step) * spec.step + spec.min;
    return clamp(v, spec.min, spec.max);
  };

  const setFrom = (clientX: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onChange(fromNorm(clamp((clientX - r.left) / r.width, 0, 1)));
  };

  const n = clamp(toNorm(value), 0, 1);
  const text = spec.pct ? `${Math.round(value * 100)}%` : `${value.toFixed(spec.dec ?? 2)}${spec.unit ?? ""}`;

  return (
    <div
      ref={ref}
      className="group relative h-[26px] cursor-ew-resize touch-none select-none"
      title="Двойной клик — сброс"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setFrom(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setFrom(e.clientX);
      }}
      onDoubleClick={() => onChange(spec.def)}
    >
      <div className="flex justify-between text-[10px] leading-[16px]">
        <span className="text-[#7b7b84] group-hover:text-[#b4b4bc]">{spec.label}</span>
        <span className="tabular-nums text-[#d2d2d8]">{text}</span>
      </div>
      <div className="absolute inset-x-0 bottom-[6px] h-px bg-[#2b2b32]" />
      <div className="absolute bottom-[6px] left-0 h-px bg-[#d8d8de]" style={{ width: `${n * 100}%` }} />
      <div className="absolute bottom-[3px] h-[7px] w-px bg-white" style={{ left: `calc(${n * 100}% - 0.5px)` }} />
    </div>
  );
}

export function Choice({
  spec,
  value,
  onChange,
}: {
  spec: ChoiceSpec;
  value: number;
  onChange: (v: number) => void;
}) {
  const n = spec.options.length;
  const step = (d: number) => onChange(mod(value + d, n));
  return (
    <div className="flex h-[26px] select-none items-center justify-between text-[10px]">
      <span className="text-[#7b7b84]">{spec.label}</span>
      <div className="flex items-center">
        <button className="px-1.5 text-[#7b7b84] hover:text-white" onClick={() => step(-1)}>
          ‹
        </button>
        <span className="min-w-[88px] cursor-pointer text-center text-[#d2d2d8]" onClick={() => step(1)}>
          {spec.options[value] ?? "—"}
        </span>
        <button className="px-1.5 text-[#7b7b84] hover:text-white" onClick={() => step(1)}>
          ›
        </button>
      </div>
    </div>
  );
}

export function Drawbars({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  const setAt = (i: number, clientY: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const n = clamp(1 - (clientY - r.top) / r.height, 0, 1);
    const v = Math.round(n * 8);
    if (v !== value[i]) {
      const next = [...value];
      next[i] = v;
      onChange(next);
    }
  };

  return (
    <div className="flex h-[92px] items-end justify-between pb-1 pt-2">
      {value.map((v, i) => (
        <div key={i} className="flex flex-col items-center gap-[4px]">
          <div
            className="relative h-[62px] w-[19px] cursor-ns-resize touch-none border border-[#2b2b32] hover:border-[#55555e]"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setAt(i, e.clientY, e.currentTarget);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) setAt(i, e.clientY, e.currentTarget);
            }}
          >
            <div
              className="absolute inset-x-0 bottom-0 border-t border-white bg-[#bdbdc4]"
              style={{ height: `${(v / 8) * 100}%`, opacity: v === 0 ? 0 : 1 }}
            />
          </div>
          <span className="text-[8px] leading-none text-[#6a6a73]">{FOOTAGES[i]}</span>
        </div>
      ))}
    </div>
  );
}
