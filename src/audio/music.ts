import { MODES, NOTE_NAMES } from "../graph/spec";

export interface Chord {
  degree: number;
  /** полутона от тоники лада, по возрастанию */
  semis: number[];
  name: string;
  start: number;
  end: number;
}

export interface MusicCtx {
  root: number;
  scale: number[];
  modeName: string;
  chordAt: (beat: number) => Chord;
}

export interface CtxProvider {
  getContext(): MusicCtx;
}

export interface NoteSink {
  noteOn(midi: number, time: number, dur: number, vel: number): void;
}

export interface Win {
  t0: number;
  t1: number;
  b0: number;
  b1: number;
  bpm: number;
}

export const mod = (n: number, m: number) => ((n % m) + m) % m;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const randInt = (a: number, b: number) => Math.floor(rand(a, b + 1));
export const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
export const midiToFreq = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function weighted<T>(items: [T, number][]): T {
  let total = 0;
  for (const [, w] of items) total += w;
  let r = Math.random() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1][0];
}

/** Ступень лада (может быть любой целой) → полутона от тоники */
export function degToSemi(scale: number[], d: number): number {
  const o = Math.floor(d / 7);
  return o * 12 + scale[mod(d, 7)];
}

/** Полутона от тоники + октава → MIDI */
export function toMidi(root: number, semi: number, octave: number): number {
  return 12 * (octave + 1) + root + semi;
}

export function chordName(root: number, semis: number[]): string {
  const rootPc = mod(root + semis[0], 12);
  const rel = semis.map((s) => mod(s - semis[0], 12));
  const has = (n: number) => rel.includes(n);
  let q: string;
  if (has(3)) q = has(6) && !has(7) ? "°" : "m";
  else if (has(4)) q = has(8) && !has(7) ? "+" : "";
  else if (has(2)) q = "sus2";
  else if (has(5)) q = "sus4";
  else q = "5";
  if (has(10)) q += "7";
  else if (has(11)) q += "maj7";
  return NOTE_NAMES[rootPc] + q;
}

export function buildKeyCtx(root: number, modeIdx: number): MusicCtx {
  const mode = MODES[clamp(Math.round(modeIdx), 0, MODES.length - 1)];
  const scale = mode.intervals;
  const semis = [scale[0], scale[2], scale[4]];
  return {
    root: mod(Math.round(root), 12),
    scale,
    modeName: mode.name,
    chordAt: (beat) => {
      const start = Math.floor(beat / 8) * 8;
      return { degree: 0, semis, name: chordName(mod(Math.round(root), 12), semis), start, end: start + 8 };
    },
  };
}

export const defaultCtx = (): MusicCtx => buildKeyCtx(2, 0);

export class Transport {
  bpm = 52;
  beat = 0;
  time = 0;
  started = false;

  step(now: number, ahead: number): Win | null {
    if (!this.started) {
      this.started = true;
      this.time = now + 0.15;
      this.beat = 0;
    }
    if (this.time < now) {
      this.beat += ((now - this.time) * this.bpm) / 60;
      this.time = now;
    }
    const target = now + ahead;
    if (target <= this.time + 1e-4) return null;
    const win: Win = {
      t0: this.time,
      t1: target,
      b0: this.beat,
      b1: this.beat + ((target - this.time) * this.bpm) / 60,
      bpm: this.bpm,
    };
    this.beat = win.b1;
    this.time = target;
    return win;
  }

  beatAt(t: number): number {
    return this.beat + ((t - this.time) * this.bpm) / 60;
  }
}
