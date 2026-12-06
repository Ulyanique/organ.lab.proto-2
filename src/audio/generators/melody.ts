import { degToSemi, toMidi, type Chord, type Win } from "../../core/music";
import { clamp, mod } from "../../core/math";
import { globalRng, type Rng } from "../../core/random";
import type { UnitHost } from "../unit";
import type { Params } from "../../graph/specTypes";
import { Generator } from "./generator";

interface Step {
  delta: number;
  duration: number;
}

interface QueuedNote {
  degree: number;
  duration: number;
  anchor: boolean;
}

const DURATION_CHOICES = [0.5, 1, 1.5, 2, 3, 4] as const;

/** Melodic memory unit: mutates a repeating contour between rests. */
export class MelodyUnit extends Generator {
  private steps: Step[] = [];
  private lastStart = 0;
  private queue: QueuedNote[] = [];
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: { rng?: Rng } = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
  }

  override reset(): void {
    super.reset();
    this.queue = [];
  }

  run(win: Win): void {
    const upstream = this.upstream();
    if (!upstream) return;
    const spb = this.secondsPerBeat(win);
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;

    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 64) {
      if (this.queue.length === 0) this.compose(this.nextBeat);
      const note = this.queue.shift();
      if (!note) break;
      const beat = this.nextBeat;
      const degree = note.anchor
        ? this.snapToChord(note.degree, upstream.chordAt(beat), upstream.scale)
        : note.degree;
      const midi = toMidi(upstream.root, degToSemi(upstream.scale, degree), 0);
      this.emit(
        midi,
        win.t0 + (beat - win.b0) * spb,
        note.duration * spb * 0.97,
        this.rng.range(0.55, 0.95),
      );
      this.nextBeat += note.duration;
      if (this.queue.length === 0) this.nextBeat += this.restLength(beat);
    }
  }

  private restLength(beat: number): number {
    const evolve = this.num("evolve");
    const factor = 1 + Math.sin(beat * 0.013 + 1) * 0.6 * evolve;
    if (this.rng.next() < 0.15) return 0;
    return Math.round((1 + this.rng.range(0, 9) * this.num("rest") * factor) * 2) / 2;
  }

  private compose(beat: number): void {
    const evolve = this.num("evolve");
    const range = this.num("range");
    const center = 7 * this.num("octave") + Math.round(Math.sin(beat * 0.021) * 3 * evolve);
    const density = clamp(this.num("density") + Math.sin(beat * 0.017 + 2) * 0.25 * evolve, 0, 1);
    const target = 3.6 - (3.6 - 0.8) * density;
    const low = center - Math.floor(range / 2);
    const high = low + range;

    let steps: Step[];
    let start: number;
    if (this.steps.length > 0 && this.rng.next() < this.num("memory")) {
      steps = this.mutate(this.steps, target);
      start =
        this.lastStart +
        this.rng.weighted<number>([
          [0, 4],
          [2, 1.5],
          [-2, 1.5],
          [1, 1],
          [-1, 1],
          [4, 0.6],
          [-4, 0.6],
        ]);
    } else {
      steps = this.fresh(target);
      const spread = Math.max(1, Math.floor(range / 3));
      start = center + this.rng.int(-spread, spread);
    }
    start = clamp(start, low, high);
    this.steps = steps;
    this.lastStart = start;

    let current = start;
    this.queue = steps.map((step, index) => {
      if (index > 0) {
        current += step.delta;
        if (current > high) current = high - 1;
        if (current < low) current = low + 1;
      }
      return {
        degree: current,
        duration: step.duration,
        anchor: index === 0 || index === steps.length - 1,
      };
    });
  }

  private duration(target: number): number {
    const spread = 0.6 * target + 0.3;
    return this.rng.weighted(
      DURATION_CHOICES.map(
        (option) => [option, Math.exp(-(((option - target) / spread) ** 2)) + 0.02] as const,
      ),
    );
  }

  private fresh(target: number): Step[] {
    const count = this.rng.int(3, 7);
    const steps: Step[] = [];
    for (let i = 0; i < count; i++) {
      steps.push({ delta: i === 0 ? 0 : this.stepDelta(), duration: this.duration(target) });
    }
    steps[count - 1].duration *= this.rng.pick([1.5, 2, 2]);
    return steps;
  }

  private mutate(source: Step[], target: number): Step[] {
    const steps = source.map((step) => ({ ...step }));
    const roll = this.rng.next();
    if (roll < 0.45) {
      steps[this.rng.int(1, steps.length - 1)].delta = this.rng.pick([-2, -1, 1, 2]);
    } else if (roll < 0.7) {
      steps[this.rng.int(0, steps.length - 1)].duration = this.duration(target);
    } else if (roll < 0.85 && steps.length > 3) {
      steps.splice(this.rng.int(1, steps.length - 2), 1);
    } else if (steps.length < 8) {
      steps.splice(this.rng.int(1, steps.length), 0, {
        delta: this.rng.pick([-1, 1, -2, 2]),
        duration: this.duration(target),
      });
    }
    return steps;
  }

  private stepDelta(): number {
    return this.rng.weighted<number>([
      [-1, 0.34],
      [1, 0.28],
      [-2, 0.12],
      [2, 0.1],
      [0, 0.05],
      [-3, 0.04],
      [3, 0.03],
      [-4, 0.02],
      [4, 0.02],
    ]);
  }

  /** Pull a note onto the nearest chord tone. */
  private snapToChord(degree: number, chord: Chord, scale: readonly number[]): number {
    const pitchClasses = new Set(chord.semis.map((s) => mod(s, 12)));
    for (const offset of [0, 1, -1, 2, -2]) {
      if (pitchClasses.has(mod(degToSemi(scale, degree + offset), 12))) return degree + offset;
    }
    return degree;
  }
}
