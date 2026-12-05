import { mod } from "../../core/math";
import { clamp } from "../../core/math";
import { globalRng, type Rng } from "../../core/random";
import type { Chord, MusicCtx, Win } from "../../core/music";
import type { UnitHost } from "../unit";
import type { Params } from "../../graph/specTypes";
import { Generator } from "./generator";

function permutations(count: number): number[][] {
  const out: number[][] = [];
  const walk = (current: number[], rest: number[]) => {
    if (rest.length === 0) {
      out.push(current);
      return;
    }
    rest.forEach((value, index) =>
      walk(
        [...current, value],
        rest.filter((_, i) => i !== index),
      ),
    );
  };
  walk(
    [],
    Array.from({ length: count }, (_, i) => i),
  );
  return out;
}

const PERMS: Record<number, number[][]> = { 3: permutations(3), 4: permutations(4) };

/** Closest MIDI pitch with the given pitch class inside `[low, high]`. */
function nearestPitch(pitchClass: number, target: number, low: number, high: number): number {
  let best = low + mod(pitchClass - low, 12);
  for (let midi = low; midi <= high; midi++) {
    if (mod(midi, 12) === pitchClass && Math.abs(midi - target) < Math.abs(best - target)) {
      best = midi;
    }
  }
  return best;
}

/**
 * Four-part chorale generator with voice-leading cost minimisation.
 * Picks the voicing permutation that moves the least from the previous chord.
 */
export class ChoraleUnit extends Generator {
  private previous: number[] = [];
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: { rng?: Rng } = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
  }

  override reset(): void {
    super.reset();
    this.previous = [];
  }

  run(win: Win): void {
    const upstream = this.upstream();
    if (!upstream) return;
    const spb = this.secondsPerBeat(win);
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;

    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 16) {
      const beat = this.nextBeat;
      const chord = upstream.chordAt(beat);
      const voices = clamp(Math.round(this.num("voices")), 3, 4);
      const center = 12 * (this.num("octave") + 1) + 6;
      const voicing = this.voice(chord, upstream, center, voices);
      const order = voicing.map((_, i) => i).sort(() => this.rng.next() - 0.5);
      const stagger = this.num("stagger");
      const remaining = Math.max(1, chord.end - beat);
      order.forEach((voiceIndex, k) => {
        const offset = stagger * k * 0.8;
        const duration = Math.max(1, remaining + 0.4 - offset);
        this.emit(
          voicing[voiceIndex],
          win.t0 + (beat + offset - win.b0) * spb,
          duration * spb,
          this.rng.range(0.65, 0.9),
        );
      });
      this.nextBeat = Math.max(chord.end, beat + 0.5);
    }
  }

  private voice(chord: Chord, upstream: MusicCtx, center: number, voices: number): number[] {
    const pitchClasses: number[] = [];
    for (const semi of chord.semis) {
      const pc = mod(upstream.root + semi, 12);
      if (!pitchClasses.includes(pc)) pitchClasses.push(pc);
    }
    if (pitchClasses.length > voices) pitchClasses.splice(2, 1);
    while (pitchClasses.length > voices) pitchClasses.pop();
    for (let i = 0; pitchClasses.length < voices; i++) {
      pitchClasses.push(pitchClasses[i % pitchClasses.length]);
    }

    const low = center - 8;
    const high = center + 9;
    const anchor =
      this.previous.length === voices
        ? this.previous
        : Array.from({ length: voices }, (_, i) =>
            Math.round(low + ((high - low) * (i + 0.5)) / voices),
          );

    let best = anchor;
    let bestCost = Infinity;
    for (const perm of PERMS[voices]) {
      const result: number[] = [];
      let cost = this.rng.next() * 1.5;
      for (let i = 0; i < voices; i++) {
        const midi = nearestPitch(pitchClasses[perm[i]], anchor[i], low, high);
        cost += Math.abs(midi - anchor[i]);
        if (result.includes(midi)) cost += 20;
        result.push(midi);
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = result;
      }
    }
    this.previous = best;
    return best;
  }
}
