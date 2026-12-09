/** Turn a motif into scheduled slots; randomness remains scoped to the injected RNG. */
import { clamp } from "../../core/math";
import type { Rng } from "../../core/random";
import type { Step } from "./melodyMotif";

export interface QueuedNote {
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

interface PhraseOptions {
  phraseGaps: number;
  chordTones: number;
  expression: number;
  articulation: number;
}

export function shapeRhythm(steps: Step[], target: number, rhythmSetting: number): Step[] {
  const rhythm = Math.round(rhythmSetting);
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
  return steps;
}

export function queuePhrase(
  steps: Step[],
  start: number,
  low: number,
  high: number,
  options: PhraseOptions,
  rng: Rng,
): QueuedNote[] {
  let current = start;
  let previousRest = false;
  const gapChance = clamp(options.phraseGaps, 0, 1);
  const chordChance = clamp(options.chordTones, 0, 1);
  const expressionAmount = clamp(options.expression, 0, 1);
  const articulation = clamp(options.articulation, 0, 1);
  return steps.map((step, index) => {
    if (index > 0) {
      current += step.delta;
      if (current > high) current = high - 1;
      if (current < low) current = low + 1;
    }
    const anchor = index === 0 || index === steps.length - 1;
    // Never silence an anchor or two consecutive steps; preserve phrase length.
    const rest = !anchor && !previousRest && gapChance > 0 && rng.next() < gapChance;
    previousRest = rest;
    // Choose during composition, resolve against the chord at the actual note beat.
    const harmonic = anchor || (!rest && chordChance > 0 && rng.next() < chordChance);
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
