import { clamp } from "../../../core/math";
import { FOOTAGES } from "../../../graph/spec";
import { capturePointer, hasPointerCapture } from "../../lib/pointer";

interface DrawbarsProps {
  value: readonly number[];
  onChange: (value: number[]) => void;
}

const MAX_LEVEL = 8;

/** Hammond-style drawbar bank: drag vertically to set each harmonic's level. */
export function Drawbars({ value, onChange }: DrawbarsProps) {
  const setAt = (index: number, clientY: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const normalised = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
    const level = Math.round(normalised * MAX_LEVEL);
    if (level === value[index]) return;
    const next = [...value];
    next[index] = level;
    onChange(next);
  };

  return (
    <div
      className="flex h-[92px] items-end justify-between pb-1 pt-2"
      role="group"
      aria-label="Регистры"
    >
      {value.map((level, index) => (
        <div key={index} className="flex flex-col items-center gap-[4px]">
          <div
            role="slider"
            tabIndex={0}
            aria-label={`Футаж ${FOOTAGES[index] ?? index + 1}`}
            aria-valuemin={0}
            aria-valuemax={MAX_LEVEL}
            aria-valuenow={level}
            className="relative h-[62px] w-[19px] cursor-ns-resize touch-none border border-[#2b2b32] hover:border-[#55555e] focus-visible:border-white"
            onPointerDown={(event) => {
              event.stopPropagation();
              capturePointer(event.currentTarget, event.pointerId);
              setAt(index, event.clientY, event.currentTarget);
            }}
            onPointerMove={(event) => {
              if (hasPointerCapture(event.currentTarget, event.pointerId)) {
                setAt(index, event.clientY, event.currentTarget);
              }
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
              event.preventDefault();
              const delta = event.key === "ArrowUp" ? 1 : -1;
              const next = [...value];
              next[index] = clamp(level + delta, 0, MAX_LEVEL);
              onChange(next);
            }}
          >
            <div
              className="absolute inset-x-0 bottom-0 border-t border-white bg-[#bdbdc4]"
              style={{
                height: `${(level / MAX_LEVEL) * 100}%`,
                opacity: level === 0 ? 0 : 1,
              }}
            />
          </div>
          <span className="text-[8px] leading-none text-[#6a6a73]">{FOOTAGES[index]}</span>
        </div>
      ))}
    </div>
  );
}
