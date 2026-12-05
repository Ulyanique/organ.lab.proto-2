import { chordName, degToSemi, type Chord, type MusicCtx, type Win } from "../../core/music";
import { clamp } from "../../core/math";
import { globalRng, type Rng } from "../../core/random";
import type { ContextSource } from "../types";
import type { UnitHost } from "../unit";
import type { Params } from "../../graph/specTypes";
import { Generator } from "./generator";

/** Markov chain of tonic-relative scale degrees (row = from, column = to). */
const TRANSITIONS: readonly (readonly number[])[] = [
  [0.0, 1.2, 1.5, 3.0, 2.5, 3.0, 2.0],
  [4.0, 0.0, 0.5, 1.0, 1.5, 1.0, 1.0],
  [2.0, 0.5, 0.0, 2.0, 1.5, 3.0, 2.0],
  [3.0, 1.0, 1.0, 0.0, 3.0, 2.0, 1.5],
  [4.0, 1.0, 1.0, 1.5, 0.0, 3.0, 1.0],
  [2.5, 1.0, 2.0, 2.0, 3.0, 0.0, 3.0],
  [3.0, 0.7, 2.0, 2.0, 2.5, 2.0, 0.0],
];

const MAX_AHEAD_BEATS = 1;
const SEGMENT_KEEP_BEHIND = 8;

export interface HarmonyDeps {
  readonly rng?: Rng;
}

/**
 * Wandering harmony generator.
 *
 * Walks a first-order Markov chain over scale degrees and decides, per
 * segment, whether to voice a triad, an open fifth or a tension chord.
 */
export class HarmonyUnit extends Generator implements ContextSource {
  private segments: Chord[] = [];
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: HarmonyDeps = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
  }

  override reset(): void {
    super.reset();
    this.segments = [];
  }

  /** Most recent chord sequence, oldest first (for tests/inspection). */
  getSegments(): readonly Chord[] {
    return this.segments;
  }

  getContext(): MusicCtx {
    const up = this.upstream() ?? fallbackCtx;
    return {
      root: up.root,
      scale: up.scale,
      modeName: up.modeName,
      chordAt: (beat) => this.chordAt(beat, up),
    };
  }

  chordAt(beat: number, upstream: MusicCtx): Chord {
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].start <= beat) return this.segments[i];
    }
    return this.segments[0] ?? upstream.chordAt(beat);
  }

  run(win: Win): void {
    const upstream = this.upstream() ?? fallbackCtx;
    if (this.segments.length > 0 && this.lastEnd() < win.b0) this.segments = [];

    let end = this.segments.length > 0 ? this.lastEnd() : win.b0;
    let guard = 0;
    while (end < win.b1 + MAX_AHEAD_BEATS && guard++ < 16) {
      const previousDegree = this.segments.length > 0 ? this.lastDegree() : -1;
      const chord = this.makeChord(end, previousDegree, upstream);
      this.segments.push(chord);
      end = chord.end;
      const time = this.timeOf(win, chord.start);
      this.host.pulse(this.id, time, time + 1.4);
    }

    // Trim history that can no longer be queried.
    while (this.segments.length > 3 && this.segments[1].start < win.b0 - SEGMENT_KEEP_BEHIND) {
      this.segments.shift();
    }
  }

  private lastEnd(): number {
    return this.segments[this.segments.length - 1].end;
  }

  private lastDegree(): number {
    return this.segments[this.segments.length - 1].degree;
  }

  private nextDegree(previous: number, wander: number): number {
    if (previous < 0) return 0;
    const weights = TRANSITIONS[previous].map(
      (weight, to) => [to, weight * (to === 0 ? 1 + (1 - wander) * 3 : 1)] as const,
    );
    return this.rng.weighted(weights.filter(([, weight]) => weight > 0));
  }

  private makeChord(start: number, previousDegree: number, upstream: MusicCtx): Chord {
    const wander = clamp(this.num("wander"), 0, 1);
    const tension = clamp(this.num("tension"), 0, 1);
    const open = clamp(this.num("open"), 0, 1);
    const length = clamp(this.num("length"), 4, 24);

    const degree = this.nextDegree(previousDegree, wander);
    const semi = (d: number) => degToSemi(upstream.scale, d);
    const roll = this.rng.next();

    let semis: number[];
    if (roll < open) {
      semis = [semi(degree), semi(degree + 4), semi(degree) + 12];
    } else {
      const degrees = [degree, degree + 2, degree + 4];
      if (roll < open + tension * 0.45) {
        const variant = this.rng.next();
        if (variant < 0.35) degrees.splice(1, 1, degree + 1);
        else if (variant < 0.6) degrees.splice(1, 1, degree + 3);
        else degrees.push(degree + 6);
      } else if (this.rng.next() < tension * 0.3) {
        degrees.push(degree + 6);
      }
      semis = degrees.map(semi);
    }

    const factor =
      previousDegree < 0
        ? 1
        : this.rng.weighted<number>([
            [1, 6],
            [1.5, 1.5],
            [0.75, 1.5],
          ]);
    const beats = Math.max(3, Math.round(length * factor));
    return {
      degree,
      semis,
      name: chordName(upstream.root, semis),
      start,
      end: start + beats,
    };
  }
}

/** Neutral context used before any key/harmony is wired up. */
const fallbackCtx = {
  root: 0,
  scale: [0, 2, 3, 5, 7, 8, 10],
  modeName: "Фригийский",
  chordAt: (beat: number): Chord => ({
    degree: 0,
    semis: [0, 3, 7],
    name: chordName(0, [0, 3, 7]),
    start: Math.floor(beat / 8) * 8,
    end: Math.floor(beat / 8) * 8 + 8,
  }),
} satisfies MusicCtx;
