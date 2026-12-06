/**
 * Musical primitives: pitch, scales, chords, and the beat transport.
 *
 * This module is intentionally free of Web Audio and React — it is the pure
 * "theory" layer that every generator and every test builds on.
 */
import { clamp, mod } from "../core/math";

export interface Chord {
  readonly degree: number;
  /** Semitone offsets from the tonic, ascending. */
  readonly semis: readonly number[];
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

export interface MusicCtx {
  readonly root: number;
  readonly scale: readonly number[];
  readonly modeName: string;
  readonly chordAt: (beat: number) => Chord;
}

/** Supplies a harmonic context to downstream generators. */
export interface CtxProvider {
  getContext(): MusicCtx;
}

/** Receives scheduled notes from upstream generators. */
export interface NoteSink {
  noteOn(midi: number, time: number, duration: number, velocity: number): void;
}

/** A scheduling window: `[t0, t1]` seconds covering `[b0, b1]` beats. */
export interface Win {
  readonly t0: number;
  readonly t1: number;
  readonly b0: number;
  readonly b1: number;
  readonly bpm: number;
}

export const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export interface Mode {
  readonly name: string;
  readonly intervals: readonly number[];
}

export const MODES: readonly Mode[] = [
  { name: "Фригийский", intervals: [0, 1, 3, 5, 7, 8, 10] },
  { name: "Эолийский", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { name: "Дорийский", intervals: [0, 2, 3, 5, 7, 9, 10] },
  { name: "Гарм. минор", intervals: [0, 2, 3, 5, 7, 8, 11] },
  { name: "Фриг. доминант.", intervals: [0, 1, 4, 5, 7, 8, 10] },
  { name: "Локрийский", intervals: [0, 1, 3, 5, 6, 8, 10] },
  { name: "Двойной гарм.", intervals: [0, 1, 4, 5, 7, 8, 11] },
  { name: "Венгерский", intervals: [0, 2, 3, 6, 7, 8, 11] },
];

/** Standard 12-TET reference pitch. */
export const A4_MIDI = 69;
export const A4_HZ = 440;

export const midiToFreq = (midi: number): number => A4_HZ * Math.pow(2, (midi - A4_MIDI) / 12);

export const freqToMidi = (hz: number): number => A4_MIDI + 12 * Math.log2(hz / A4_HZ);

/** Scale degree (any integer, may cross octaves) → semitones from the tonic. */
export function degToSemi(scale: readonly number[], degree: number): number {
  const octave = Math.floor(degree / 7);
  return octave * 12 + scale[mod(degree, 7)];
}

/** Semitones from the tonic + octave → MIDI note. */
export function toMidi(root: number, semi: number, octave: number): number {
  return 12 * (octave + 1) + root + semi;
}

/** Human-readable chord symbol from a root pitch class and semitone set. */
export function chordName(root: number, semis: readonly number[]): string {
  const rootPc = mod(root + semis[0], 12);
  const rel = semis.map((s) => mod(s - semis[0], 12));
  const has = (n: number) => rel.includes(n);
  let quality: string;
  if (has(3)) quality = has(6) && !has(7) ? "°" : "m";
  else if (has(4)) quality = has(8) && !has(7) ? "+" : "";
  else if (has(2)) quality = "sus2";
  else if (has(5)) quality = "sus4";
  else quality = "5";
  if (has(10)) quality += "7";
  else if (has(11)) quality += "maj7";
  return NOTE_NAMES[rootPc] + quality;
}

/** Build a static harmonic context from a key spec. */
export function buildKeyCtx(root: number, modeIndex: number): MusicCtx {
  const mode = MODES[clamp(Math.round(modeIndex), 0, MODES.length - 1)];
  const scale = mode.intervals;
  const semis = [scale[0], scale[2], scale[4]];
  const safeRoot = mod(Math.round(root), 12);
  return {
    root: safeRoot,
    scale,
    modeName: mode.name,
    chordAt: (beat) => {
      const start = Math.floor(beat / 8) * 8;
      return {
        degree: 0,
        semis,
        name: chordName(safeRoot, semis),
        start,
        end: start + 8,
      };
    },
  };
}

export const defaultCtx = (): MusicCtx => buildKeyCtx(2, 0);

/**
 * Beat/time transport with look-ahead scheduling.
 *
 * `step(now, ahead)` advances the transport to `now + ahead` and returns the
 * window that still needs to be scheduled, or `null` when nothing is due.
 */
export class Transport {
  bpm = 52;
  beat = 0;
  time = 0;
  started = false;

  step(now: number, ahead: number): Win | null {
    if (!this.started) {
      this.started = true;
      this.time = now + ahead * 0.15;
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

  beatAt(time: number): number {
    return this.beat + ((time - this.time) * this.bpm) / 60;
  }

  reset(): void {
    this.beat = 0;
    this.time = 0;
    this.started = false;
  }
}
