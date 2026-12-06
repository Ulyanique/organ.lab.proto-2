/**
 * Pluggable harmony models.
 *
 * Each model decides, given the previous scale degree and the musical
 * context, what the next chord is. `HarmonyUnit` owns the engine loop,
 * the parameter values and the RNG; a model is pure arithmetic over them.
 *
 * A model must be deterministic for a fixed seed: all randomness goes
 * through the `rng` passed in, never through `globalRng`.
 */
import { chordName, degToSemi, type Chord, type MusicCtx } from "../../core/music";
import { clamp } from "../../core/math";
import type { Rng } from "../../core/random";

/** Parameters shared by every model; a model reads only what it needs. */
export interface HarmonyOpts {
  readonly wander: number;
  readonly tension: number;
  readonly open: number;
  readonly length: number;
}

export interface HarmonyModel {
  /** Stable id, stored in the patch and shown nowhere. */
  readonly id: string;
  /** Human name, shown in the `Модель` choice on the Harmony node. */
  readonly name: string;
  /**
   * Build the next chord after `previousDegree` (-1 when none yet),
   * starting at beat `start`.
   */
  nextChord(
    start: number,
    previousDegree: number,
    upstream: MusicCtx,
    rng: Rng,
    opts: HarmonyOpts,
  ): Chord;
}

/** Semi from a scale degree, reading through the upstream scale. */
const semi = (scale: readonly number[], degree: number): number => degToSemi(scale, degree);

/** Build a chord object with the given parameters. */
const chord = (
  degree: number,
  root: number,
  semis: readonly number[],
  start: number,
  beats: number,
): Chord => ({
  degree,
  semis,
  name: chordName(root, semis),
  start,
  end: start + beats,
});

/** Weighted choice: `[[value, weight], …]`. */
const pick = <T>(rng: Rng, choices: readonly [T, number][]): T => rng.weighted(choices);

/**
 * First-order Markov chain over tonic-relative scale degrees.
 *
 * The original harmony generator, unchanged: wander selects how far the chain
 * drifts from the home degree, tension adds colour notes, open selects empty
 * fifths, and length sets the segment duration.
 */
export class MarkovModel implements HarmonyModel {
  readonly id = "markov";
  readonly name = "Марковская цепь";

  // TRANSITIONS[row = from][col = to], degrees 0..6.
  private readonly transitions: readonly (readonly number[])[] = [
    [0, 1.2, 1.5, 3.0, 2.5, 3.0, 2.0],
    [4.0, 0, 0.5, 1.0, 1.5, 1.0, 1.0],
    [2.0, 0.5, 0, 2.0, 1.5, 3.0, 2.0],
    [3.0, 1.0, 1.0, 0, 3.0, 2.0, 1.5],
    [4.0, 1.0, 1.0, 1.5, 0, 3.0, 1.0],
    [2.5, 1.0, 2.0, 2.0, 3.0, 0, 3.0],
    [3.0, 0.7, 2.0, 2.0, 2.5, 2.0, 0],
  ];

  nextChord(
    start: number,
    previous: number,
    upstream: MusicCtx,
    rng: Rng,
    opts: HarmonyOpts,
  ): Chord {
    const wander = clamp(opts.wander, 0, 1);
    const tension = clamp(opts.tension, 0, 1);
    const open = clamp(opts.open, 0, 1);
    const length = clamp(opts.length, 4, 24);

    const degree = previous < 0 ? 0 : this.nextDegree(previous, wander, rng);
    const scale = upstream.scale;
    const root = upstream.root;

    let semis: number[];
    const roll = rng.next();
    if (roll < open) {
      semis = [semi(scale, degree), semi(scale, degree + 4), semi(scale, degree) + 12];
    } else {
      const degrees = [degree, degree + 2, degree + 4];
      if (roll < open + tension * 0.45) {
        const variant = rng.next();
        if (variant < 0.35) degrees.splice(1, 1, degree + 1);
        else if (variant < 0.6) degrees.splice(1, 1, degree + 3);
        else degrees.push(degree + 6);
      } else if (rng.next() < tension * 0.3) {
        degrees.push(degree + 6);
      }
      semis = degrees.map((d) => semi(scale, d));
    }

    const factor =
      previous < 0
        ? 1
        : pick(rng, [
            [1, 6],
            [1.5, 1.5],
            [0.75, 1.5],
          ]);
    const beats = Math.max(3, Math.round(length * factor));
    return chord(degree, root, semis, start, beats);
  }

  private nextDegree(previous: number, wander: number, rng: Rng): number {
    const weights = this.transitions[previous].map(
      (weight, to) => [to, weight * (to === 0 ? 1 + (1 - wander) * 3 : 1)] as const,
    ) as readonly [number, number][];
    return pick(
      rng,
      weights.filter(([, weight]) => weight > 0),
    );
  }
}

/**
 * Functional harmony: tonic / subdominant / dominant with cadences.
 *
 * The chain lives on functional degrees (I = 0, IV = 3, V = 4) rather than
 * raw scale degrees. After IV the dominant is likely; after V the tonic is
 * likely (a cadence). This keeps the music in one key instead of drifting
 * like the Markov chain, which suits slow, dark drones.
 */
export class FunctionalModel implements HarmonyModel {
  readonly id = "functional";
  readonly name = "Функциональная";

  // functionalDegree -> next functional degree weights.
  private readonly transitions: Record<number, readonly [number, number][]> = {
    0: [
      [3, 2],
      [4, 2],
    ], // I -> IV or V
    3: [
      [4, 3],
      [0, 1],
    ], // IV -> V (likely) or I
    4: [[0, 4]], // V -> I (cadence)
  };

  private readonly semisByDegree: Record<number, readonly number[]> = {
    0: [0, 2, 4], // tonic triad
    3: [3, 5, 7], // subdominant triad
    4: [2, 4, 6, 9], // dominant seventh-ish (root, third, fifth, seventh)
  };

  nextChord(
    start: number,
    previous: number,
    upstream: MusicCtx,
    rng: Rng,
    opts: HarmonyOpts,
  ): Chord {
    const tension = clamp(opts.tension, 0, 1);
    const length = clamp(opts.length, 4, 24);
    const scale = upstream.scale;
    const root = upstream.root;

    let degree: number;
    if (previous < 0) {
      degree = 0;
    } else {
      const options = this.transitions[previous] ?? [[0, 1]];
      degree = pick(rng, options);
    }

    let semis = [...this.semisByDegree[degree]];
    // Tension occasionally adds a colour note to the dominant.
    if (degree === 4 && rng.next() < tension * 0.5) semis = [...semis, 11];

    const factor = pick(rng, [
      [1, 5],
      [1.5, 1],
      [0.75, 1],
    ]);
    const beats = Math.max(4, Math.round(length * factor));
    return chord(
      degree,
      root,
      semis.map((s) => semi(scale, s)),
      start,
      beats,
    );
  }
}

/**
 * Drone: one long-held chord, rarely shifting to the fifth or back.
 *
 * Minimal harmonic movement — a single tonic or dominant pedal that changes
 * every several bars. Tension adds a ninth or a sparse upper note; open is
 * ignored (a drone is already open).
 */
export class DroneModel implements HarmonyModel {
  readonly id = "drone";
  readonly name = "Дрон";

  nextChord(
    start: number,
    previous: number,
    upstream: MusicCtx,
    rng: Rng,
    opts: HarmonyOpts,
  ): Chord {
    const tension = clamp(opts.tension, 0, 1);
    const length = clamp(opts.length, 4, 24);
    const scale = upstream.scale;
    const root = upstream.root;

    // Stay on the same degree, or nudge to the fifth, or return home.
    let degree: number;
    if (previous < 0) {
      degree = 0;
    } else {
      const roll = rng.next();
      if (roll < 0.7) degree = previous;
      else if (roll < 0.85) degree = 4;
      else degree = 0;
    }

    let semis: number[];
    if (degree === 0) {
      semis = [0, 7]; // tonic fifth drone
      if (rng.next() < tension * 0.4) semis = [...semis, 2]; // add ninth
    } else {
      semis = [2, 7]; // dominant fifth drone
      if (rng.next() < tension * 0.4) semis = [...semis, 11];
    }

    // Drones hold long: 2–3× the nominal length.
    const factor = pick(rng, [
      [1, 2],
      [2, 1],
      [3, 0.5],
    ]);
    const beats = Math.max(6, Math.round(length * factor));
    return chord(
      degree,
      root,
      semis.map((s) => semi(scale, s)),
      start,
      beats,
    );
  }
}

export const HARMONY_MODELS: readonly HarmonyModel[] = [
  new MarkovModel(),
  new FunctionalModel(),
  new DroneModel(),
];

export function harmonyModelById(id: string | undefined): HarmonyModel {
  return HARMONY_MODELS.find((model) => model.id === id) ?? HARMONY_MODELS[0];
}

/** Index of a model id in `HARMONY_MODELS`, for a `<choice>` param. */
export function harmonyModelIndex(id: string | undefined): number {
  const at = HARMONY_MODELS.findIndex((model) => model.id === id);
  return at === -1 ? 0 : at;
}

/** Model by choice index, clamping out-of-range values. */
export function harmonyModelByIndex(index: number): HarmonyModel {
  return HARMONY_MODELS[Math.max(0, Math.min(index, HARMONY_MODELS.length - 1))];
}
