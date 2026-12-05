import { mod } from "../../../core/math";
import type { ChoiceSpec } from "../../../graph/specTypes";

interface ChoiceProps {
  spec: ChoiceSpec;
  value: number;
  onChange: (value: number) => void;
}

/** Stepper selector for small discrete option sets. */
export function Choice({ spec, value, onChange }: ChoiceProps) {
  const count = spec.options.length;
  const step = (delta: number) => onChange(mod(value + delta, count));

  return (
    <div className="flex h-[26px] select-none items-center justify-between text-[10px]">
      <span className="text-[#7b7b84]">{spec.label}</span>
      <div className="flex items-center">
        <button
          type="button"
          aria-label={`${spec.label}: предыдущий`}
          className="px-1.5 text-[#7b7b84] hover:text-white"
          onClick={() => step(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          aria-label={`${spec.label}: текущее`}
          className="min-w-[88px] text-center text-[#d2d2d8]"
          onClick={() => step(1)}
        >
          {spec.options[value] ?? "—"}
        </button>
        <button
          type="button"
          aria-label={`${spec.label}: следующий`}
          className="px-1.5 text-[#7b7b84] hover:text-white"
          onClick={() => step(1)}
        >
          ›
        </button>
      </div>
    </div>
  );
}
