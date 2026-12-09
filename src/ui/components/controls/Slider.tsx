import { useRef } from "react";
import { clamp } from "../../../core/math";
import type { SliderSpec } from "../../../graph/specTypes";
import { formatSliderValue } from "../../lib/format";
import { capturePointer } from "../../lib/pointer";
import { useControlGesture } from "../../hooks/useControlGesture";
import { useLatest } from "../../hooks/useLatest";

interface SliderProps {
  spec: SliderSpec;
  value: number;
  onChange: (value: number, group?: symbol) => void;
}

/**
 * Two-row control: the label and its value sit on their own text line, and the
 * rail lives on a separate track row underneath.
 *
 * They must not share rows. The previous layout pinned the text to the bottom of
 * a 26 px box and drew the rail at `bottom-6px`, which put a 1 px line straight
 * through the glyphs' descenders — illegible on any label with «у», «р», «д» or
 * «б», and unfixable through colour alone.
 *
 * The rail is a full-width hit target, not a 1 px line: dragging anywhere on the
 * track jumps the value there, which is what the cursor implies.
 *
 * The value is tracked in "normalised" space (0..1) so logarithmic sliders feel
 * linear under the pointer; on pointer-up the discrete `step` is applied.
 */
export function Slider({ spec, value, onChange }: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const { begin, end } = useControlGesture();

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

  const setFromPointer = (clientX: number, group: symbol) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    onChange(fromNormalised(clamp((clientX - rect.left) / rect.width, 0, 1)), group);
  };

  const setFromPointerRef = useLatest(setFromPointer);
  const normalised = clamp(toNormalised(value), 0, 1);
  const percent = normalised * 100;

  return (
    <div className="group select-none" role="group" aria-label={spec.label}>
      <div className="flex items-baseline justify-between text-[10px] leading-[14px]">
        <span className="text-[#a0a0aa] group-hover:text-[#c8c8d0]">{spec.label}</span>
        <span className="tabular-nums text-[#e4e4ea]">{formatSliderValue(value, spec)}</span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        aria-label={spec.label}
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={value}
        aria-valuetext={formatSliderValue(value, spec)}
        tabIndex={0}
        title="Двойной клик — сброс"
        className="relative h-[14px] cursor-ew-resize touch-none"
        onPointerDown={(event) => {
          event.stopPropagation();
          const group = begin(event.pointerId, (move, token) =>
            setFromPointerRef.current(move.clientX, token),
          );
          if (!group) return;
          capturePointer(event.currentTarget, event.pointerId);
          setFromPointer(event.clientX, group);
        }}
        onPointerUp={(event) => {
          end(event.pointerId);
        }}
        onPointerCancel={(event) => {
          end(event.pointerId);
        }}
        onLostPointerCapture={(event) => {
          end(event.pointerId);
        }}
        onDoubleClick={() => onChange(spec.def)}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          const delta = spec.step ?? (spec.max - spec.min) / 100;
          let next: number;
          switch (event.key) {
            case "Home":
              next = spec.min;
              break;
            case "End":
              next = spec.max;
              break;
            case "ArrowRight":
            case "ArrowUp":
              next = clamp(value + delta, spec.min, spec.max);
              break;
            case "ArrowLeft":
            case "ArrowDown":
              next = clamp(value - delta, spec.min, spec.max);
              break;
            default:
              return;
          }
          event.preventDefault();
          event.stopPropagation();
          if (next !== value) onChange(next);
        }}
      >
        {/* Rail, centred in the 14 px target so the pointer does not have to be exact. */}
        <div className="absolute inset-x-0 top-[6px] h-[2px] rounded-full bg-[#333340]" />
        <div
          className="absolute top-[6px] left-0 h-[2px] rounded-full bg-[#c9c9d2]"
          style={{ width: `${percent}%` }}
        />
        <div
          className="absolute top-[2px] h-[10px] w-[2px] -translate-x-1/2 bg-white"
          style={{ left: `${percent}%` }}
        />
      </div>
    </div>
  );
}
