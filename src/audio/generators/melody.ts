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

interface Motif {
  steps: Step[];
  start: number;
}

interface QueuedNote {
  degree: number;
  duration: number;
  gate: number;
  anchor: boolean;
  first: boolean;
  last: boolean;
  low: number;
  high: number;
  harmonic: boolean;
  rest: boolean;
  expression: number;
  expressionAmount: number;
}

const DURATION_CHOICES = [0.5, 1, 1.5, 2, 3, 4] as const;
const MOTIF_LIMIT = 4;

/** Melodic memory unit: mutates a repeating contour between rests. */
export class MelodyUnit extends Generator {
  private motifs: Motif[] = [];
  private queue: QueuedNote[] = [];
  private previousEnding: { degree: number; end: number } | null = null;
  private readonly rng: Rng;
  private contour: number;
  private rhythm: number;

  constructor(host: UnitHost, id: string, params: Params, deps: { rng?: Rng } = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
    this.contour = this.num("contour");
    this.rhythm = this.num("rhythm");
  }

  protected override onParams(): void {
    const contour = this.num("contour");
    const rhythm = this.num("rhythm");
    if (contour !== this.contour || rhythm !== this.rhythm) {
      // Finish the queued phrase, then create a fresh motif with the new settings.
      this.motifs = [];
      this.contour = contour;
      this.rhythm = rhythm;
    }
  }

  override reset(): void {
    super.reset();
    this.queue = [];
    this.previousEnding = null;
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
      if (!note.rest) {
        let degree = note.degree;
        if (note.harmonic) {
          const chord = upstream.chordAt(beat);
          const previous = this.previousEnding;
          // Only bridge nearby phrases; long rests remain free to restart elsewhere.
          if (note.first && previous && beat >= previous.end && beat - previous.end <= 8) {
            const low = Math.max(note.low, previous.degree - 4);
            const high = Math.min(note.high, previous.degree + 4);
            if (low <= high) {
              degree =
                this.snapToChord(clamp(degree, low, high), chord, upstream.scale, low, high) ??
                this.snapToChord(note.degree, chord, upstream.scale, note.low, note.high) ??
                note.degree;
            } else {
              degree =
                this.snapToChord(degree, chord, upstream.scale, note.low, note.high) ?? degree;
            }
          } else {
            degree = this.snapToChord(degree, chord, upstream.scale, note.low, note.high) ?? degree;
          }
        }
        if (note.last) this.previousEnding = { degree, end: beat + note.duration };
        const midi = toMidi(upstream.root, degToSemi(upstream.scale, degree), 0);
        const naturalVelocity = this.rng.range(0.55, 0.95);
        const velocity =
          naturalVelocity * (1 - note.expressionAmount) + note.expression * note.expressionAmount;
        this.emit(midi, win.t0 + (beat - win.b0) * spb, note.duration * spb * note.gate, velocity);
      }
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
    if (this.motifs.length > 0 && this.rng.next() < this.num("memory")) {
      // Recent phrases are favoured, but older motifs can return in a new form.
      const source =
        this.motifs.length === 1
          ? this.motifs[0]
          : this.rng.weighted(this.motifs.map((motif, index) => [motif, index + 1] as const));
      steps = this.mutate(source.steps, target);
      start =
        source.start +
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
    const rhythm = Math.round(this.num("rhythm"));
    if (rhythm === 1 || rhythm === 2 || rhythm === 3) {
      const base = [0.5, 1, 2, 4].reduce((best, value) =>
        Math.abs(value - target) < Math.abs(best - target) ? value : best,
      );
      // Even pulses or alternating long-short / short-long pairs; hold the ending.
      steps = steps.map((step, index) => ({
        ...step,
        duration:
          index === steps.length - 1
            ? base * 2
            : rhythm === 1
              ? base
              : base * ((index % 2 === 0) === (rhythm === 2) ? 1.5 : 0.5),
      }));
    }
    start = clamp(start, low, high);
    this.motifs.push({ steps, start });
    if (this.motifs.length > MOTIF_LIMIT) this.motifs.shift();

    let current = start;
    let previousRest = false;
    const gapChance = clamp(this.num("phraseGaps"), 0, 1);
    const chordChance = clamp(this.num("chordTones"), 0, 1);
    const expressionAmount = clamp(this.num("expression"), 0, 1);
    const articulation = clamp(this.num("articulation"), 0, 1);
    this.queue = steps.map((step, index) => {
      if (index > 0) {
        current += step.delta;
        if (current > high) current = high - 1;
        if (current < low) current = low + 1;
      }
      const anchor = index === 0 || index === steps.length - 1;
      // Never silence an anchor or two consecutive steps; preserve phrase length.
      const rest = !anchor && !previousRest && gapChance > 0 && this.rng.next() < gapChance;
      previousRest = rest;
      // Choose during composition, resolve against the chord at the actual note beat.
      const harmonic = anchor || (!rest && chordChance > 0 && this.rng.next() < chordChance);
      // A gentle phrase-shaped rise and fall, including the positions of rests.
      const expression = 0.65 + 0.3 * Math.sin((Math.PI * index) / (steps.length - 1));
      return {
        degree: current,
        duration: step.duration,
        // The slot's duration still advances the clock; only its sounding part changes.
        gate: anchor ? 0.97 : 0.97 - 0.42 * articulation,
        anchor,
        first: index === 0,
        last: index === steps.length - 1,
        low,
        high,
        harmonic,
        rest,
        expression,
        expressionAmount,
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
    const selected = Math.round(this.num("contour"));
    const contour = selected >= 1 && selected <= 3 ? selected : this.rng.int(1, 3);
    const direction = this.rng.pick([-1, 1]);
    const peak = this.rng.int(Math.max(1, Math.floor(count / 3)), count - 2);
    const steps: Step[] = [];
    for (let i = 0; i < count; i++) {
      let delta = 0;
      if (i > 0) {
        if (contour === 1) {
          // Mostly stepwise, with small turns so phrases do not become scales.
          delta = this.rng.weighted([
            [-1, 4],
            [1, 4],
            [-2, 1],
            [2, 1],
            [0, 0.5],
          ]);
        } else if (contour === 2) {
          // A direction change around an apex creates a recognisable phrase arc.
          const sign = i <= peak ? direction : -direction;
          delta =
            sign *
            this.rng.weighted([
              [1, 5],
              [2, 2],
              [-1, 0.7],
              [0, 0.5],
            ]);
        } else {
          // Larger intervals are followed by a step back toward the previous note.
          const previous = steps[i - 1].delta;
          delta =
            Math.abs(previous) >= 3
              ? -Math.sign(previous) * this.rng.pick([1, 1, 2])
              : direction *
                this.rng.weighted([
                  [3, 3],
                  [4, 2],
                  [-3, 3],
                  [-4, 2],
                  [1, 2],
                  [-1, 2],
                ]);
        }
      }
      steps.push({ delta, duration: this.duration(target) });
    }
    steps[count - 1].duration *= this.rng.pick([1.5, 2, 2]);
    return steps;
  }

  private mutate(source: Step[], target: number): Step[] {
    const steps = source.map((step) => ({ ...step }));
    const roll = this.rng.next();
    if (roll < 0.32) {
      steps[this.rng.int(1, steps.length - 1)].delta = this.rng.pick([-2, -1, 1, 2]);
    } else if (roll < 0.52) {
      steps[this.rng.int(0, steps.length - 1)].duration = this.duration(target);
    } else if (roll < 0.67) {
      // Inversion preserves the rhythm but mirrors the melodic intervals.
      for (let i = 1; i < steps.length; i++) steps[i].delta *= -1;
    } else if (roll < 0.8) {
      // Reverse the contour and its rhythm while preserving the initial zero delta.
      return steps.map((_, i) => ({
        delta: i === 0 ? 0 : -source[source.length - i].delta,
        duration: source[source.length - 1 - i].duration,
      }));
    } else if (roll < 0.9 && steps.length > 3) {
      steps.splice(this.rng.int(1, steps.length - 2), 1);
    } else if (steps.length < 8) {
      steps.splice(this.rng.int(1, steps.length), 0, {
        delta: this.rng.pick([-1, 1, -2, 2]),
        duration: this.duration(target),
      });
    }
    return steps;
  }

  /** Pull a note onto the nearest chord tone. */
  private snapToChord(
    degree: number,
    chord: Chord,
    scale: readonly number[],
    low: number,
    high: number,
  ): number | null {
    const pitchClasses = new Set(chord.semis.map((s) => mod(s, 12)));
    // Search the configured range, preserving the existing upward tie-break.
    for (let distance = 0; distance <= high - low; distance++) {
      for (const candidate of distance === 0 ? [degree] : [degree + distance, degree - distance]) {
        if (
          candidate >= low &&
          candidate <= high &&
          pitchClasses.has(mod(degToSemi(scale, candidate), 12))
        ) {
          return candidate;
        }
      }
    }
    return null;
  }
}
