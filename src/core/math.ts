/**
 * Pure math helpers shared by the musical core and the UI.
 * Kept dependency-free and side-effect-free so they are trivially testable.
 */

/** Positive modulo: `mod(-1, 12) === 11`. */
export const mod = (n: number, m: number): number => ((n % m) + m) % m;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Snap `value` to the nearest multiple of `step`.
 *
 * Lives in `core` because the graph layer (clipboard/grid placement) needs it
 * and must not import from `ui`; the canvas re-exports it as the grid contract.
 */
export const snapValue = (value: number, step: number): number => Math.round(value / step) * step;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Deep-freeze helper used to keep module-level constants immutable. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.getOwnPropertyNames(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}
