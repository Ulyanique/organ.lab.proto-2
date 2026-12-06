/**
 * Deterministic pseudo-random utilities.
 *
 * All stochastic musical decisions go through {@link Rng} so that a session can
 * be reproduced from a seed — a hard requirement for golden tests and for
 * "replay this patch" features later on.
 */

/** Seeded mulberry32 generator — small, fast, good enough for musical choice. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** Uniform in `[0, 1)`. */
  next(): number;
  /** Uniform in `[min, max)`. */
  range(min: number, max: number): number;
  /** Integer in `[min, max]` (inclusive). */
  int(min: number, max: number): number;
  /** Uniform element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Weighted choice from `[value, weight]` pairs. */
  weighted<T>(items: readonly (readonly [T, number])[]): T;
}

/** Public seeded factory. */
export function createRng(seed: number): Rng {
  const next = mulberry32(seed);
  const range = (min: number, max: number) => min + next() * (max - min);
  return {
    next,
    range,
    int: (min, max) => Math.floor(range(min, max + 1)),
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new Error("pick() called with an empty array");
      return items[Math.floor(next() * items.length)];
    },
    weighted<T>(items: readonly (readonly [T, number])[]): T {
      let total = 0;
      for (const [, w] of items) if (w > 0) total += w;
      if (total <= 0) throw new Error("weighted() called without positive weights");
      let r = next() * total;
      for (const [value, w] of items) {
        if (w <= 0) continue;
        r -= w;
        if (r <= 0) return value;
      }
      // Floating-point safety net: return the last positively weighted option.
      for (let i = items.length - 1; i >= 0; i--) if (items[i][1] > 0) return items[i][0];
      return items[items.length - 1][0];
    },
  };
}

/** Process-wide default generator (seeded from the clock). */
export const globalRng: Rng = createRng((Date.now() ^ 0x9e3779b9) >>> 0);
