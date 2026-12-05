/** Presentation-only formatters. */

const pad = (n: number) => String(n).padStart(2, "0");

/** `3725` → `"01:02:05"`. Negative and fractional inputs are clamped. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  return `${pad(hours)}:${pad(minutes)}:${pad(s % 60)}`;
}

export interface SliderFormat {
  pct?: boolean;
  dec?: number;
  unit?: string;
}

/** Human value for a slider, e.g. `78%`, `2.50 с`, `2200 Гц`. */
export function formatSliderValue(value: number, spec: SliderFormat): string {
  if (spec.pct) return `${Math.round(value * 100)}%`;
  return `${value.toFixed(spec.dec ?? 2)}${spec.unit ?? ""}`;
}
