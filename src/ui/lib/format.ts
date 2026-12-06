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

/**
 * Relative age of a saved slot: «только что», «5 мин назад», «3 ч назад»,
 * «вчера», then a plain date. Deterministic given `now`, so it is testable and
 * does not depend on the viewer's locale files.
 */
export function formatSavedAt(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const time = then.getTime();
  if (!Number.isFinite(time)) return "—";

  const deltaMs = now.getTime() - time;
  // A clock skew (slot in the "future") reads as fresh rather than as nonsense.
  if (deltaMs < 60_000) return "только что";

  const minutes = Math.floor(deltaMs / 60_000);
  if (minutes < 60) return `${minutes} мин назад`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;

  const days = Math.floor(hours / 24);
  if (days === 1) return "вчера";
  if (days < 7) return `${days} дн назад`;

  return `${pad(then.getDate())}.${pad(then.getMonth() + 1)}.${then.getFullYear()}`;
}
