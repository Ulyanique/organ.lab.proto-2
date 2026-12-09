/** Resolve a melody slot against harmony and the previous phrase ending. */
import { degToSemi, type Chord } from "../../core/music";
import { clamp, mod } from "../../core/math";
import type { QueuedNote } from "./melodyPhrase";

export interface PhraseEnding {
  degree: number;
  end: number;
}

export function resolveDegree(
  note: QueuedNote,
  beat: number,
  chord: Chord | null,
  scale: readonly number[],
  previousEnding: PhraseEnding | null,
): number {
  let degree = note.degree;
  if (note.harmonic && chord) {
    const previous = previousEnding;
    // Only bridge nearby phrases; long rests remain free to restart elsewhere.
    if (note.first && previous && beat >= previous.end && beat - previous.end <= 8) {
      const low = Math.max(note.low, previous.degree - 4);
      const high = Math.min(note.high, previous.degree + 4);
      if (low <= high) {
        degree =
          snapToChord(clamp(degree, low, high), chord, scale, low, high) ??
          snapToChord(note.degree, chord, scale, note.low, note.high) ??
          note.degree;
      } else {
        degree = snapToChord(degree, chord, scale, note.low, note.high) ?? degree;
      }
    } else {
      degree = snapToChord(degree, chord, scale, note.low, note.high) ?? degree;
    }
  }
  return degree;
}

/** Pull a note onto the nearest chord tone. */
function snapToChord(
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
