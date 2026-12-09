import { describe, expect, it } from "vitest";
import { createRng } from "../../src/core/random";
import { freshMotif, mutateMotif, type Step } from "../../src/audio/generators/melodyMotif";
import { queuePhrase, shapeRhythm } from "../../src/audio/generators/melodyPhrase";
import { resolveDegree } from "../../src/audio/generators/melodyPitch";

const steps: Step[] = [
  { delta: 0, duration: 1 },
  { delta: 1, duration: 2 },
  { delta: -1, duration: 3 },
  { delta: 2, duration: 4 },
];

describe("melody components", () => {
  it("constructs and mutates motifs reproducibly without modifying the source", () => {
    expect(freshMotif(1, 2, createRng(55))).toEqual(freshMotif(1, 2, createRng(55)));
    const before = structuredClone(steps);
    expect(mutateMotif(steps, 1, createRng(56))).toEqual(mutateMotif(steps, 1, createRng(56)));
    expect(steps).toEqual(before);
  });

  it("shapes rhythm without changing the motif and retains timing for rests", () => {
    const before = structuredClone(steps);
    const shaped = shapeRhythm(steps, 1, 3);
    expect(shaped.map((step) => step.duration)).toEqual([0.5, 1.5, 0.5, 2]);
    expect(steps).toEqual(before);
    const queued = queuePhrase(
      shaped,
      28,
      24,
      32,
      { phraseGaps: 1, chordTones: 1, expression: 0.4, articulation: 0.5 },
      createRng(2),
    );
    expect(queued.map((note) => note.duration)).toEqual([0.5, 1.5, 0.5, 2]);
    expect(queued.map((note) => note.rest)).toEqual([false, true, false, false]);
    expect(queued[0].gate).toBe(0.97);
    expect(queued[2].gate).toBeCloseTo(0.76);
    expect(queued[3].gate).toBe(0.97);
  });

  it("resolves pitch against a supplied chord without modifying its slot", () => {
    const note = queuePhrase(
      steps,
      28,
      24,
      36,
      {
        phraseGaps: 0,
        chordTones: 1,
        expression: 0,
        articulation: 0,
      },
      createRng(1),
    )[0];
    const before = structuredClone(note);
    const chord = { degree: 0, name: "C", semis: [0, 4, 7], start: 0, end: 8 };
    expect(resolveDegree(note, 0, chord, [0, 2, 4, 5, 7, 9, 11], null)).toBe(28);
    expect(note).toEqual(before);
  });
});
