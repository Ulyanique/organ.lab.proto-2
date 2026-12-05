import { useRef } from "react";
import { clamp } from "../../../core/math";
import type { SliderSpec } from "../../../graph/specTypes";
import { formatSliderValue } from "../../lib/format";
import { capturePointer, hasPointerCapture } from "../../lib/pointer";

interface SliderProps {
  spec: SliderSpec;
  value: number;
  onChange: (value: number) => void;
}

/**
 * The value is tracked in "normalised" space (0..1) so logarithmic sliders
 * feel linear under the pointer; on pointer-up the discrete `step` is applied.
 */
export function Slider({ spec, value, onChange }: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);

  const toNormalised = (raw: number) =>
    spec.log
      ? Math.log(raw / spec.min) / Math.log(spec.max / spec.min)
      : (raw - spec.min) / (spec.max - spec.min);

  const fromNormalised = (normalised: number) => {
    let next = spec.log
      ? spec.min * Math.pow(spec.max / spec.min, normalised)
      : spec.min + normalised * (spec.max - spec.min);
    if (spec.step) next = Math.round((next - spec.min) / spec.step) * spec.step + spec.min;
    return clamp(next, spec.min, spec.max);
  };

  const setFromPointer = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    onChange(fromNormalised(clamp((clientX - rect.left) / rect.width, 0, 1)));
  };

  const normalised = clamp(toNormalised(value), 0, 1);

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={spec.label}
      aria-valuemin={spec.min}
      aria-valuemax={spec.max}
      aria-valuenow={value}
      aria-valuetext={formatSliderValue(value, spec)}
      tabIndex={0}
      className="group relative flex h-[26px] cursor-ew-resize touch-none select-none flex-col justify-end"
      title="Двойной клик — сброс"
      onPointerDown={(event) => {
        event.stopPropagation();
        capturePointer(event.currentTarget, event.pointerId);
        setFromPointer(event.clientX);
      }}
      onPointerMove={(event) => {
        if (hasPointerCapture(event.currentTarget, event.pointerId)) {
          setFromPointer(event.clientX);
        }
      }}
      onDoubleClick={() => onChange(spec.def)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const delta = spec.step ?? (spec.max - spec.min) / 100;
        onChange(clamp(value + direction * delta, spec.min, spec.max));
      }}
    >
      <div className="flex justify-between text-[10px] leading-[16px]">
        <span className="text-[#7b7b84] group-hover:text-[#b4b4bc]">{spec.label}</span>
        <span className="tabular-nums text-[#d2d2d8]">{formatSliderValue(value, spec)}</span>
      </div>
      <div className="absolute inset-x-0 bottom-[6px] h-px bg-[#2b2b32]" />
      <div
        className="absolute bottom-[6px] left-0 h-px bg-[#d8d8de]"
        style={{ width: `${normalised * 100}%` }}
      />
      <div
        className="absolute bottom-[3px] h-[7px] w-px bg-white"
        style={{ left: `calc(${normalised * 100}% - 0.5px)` }}
      />
    </div>
  );
}
