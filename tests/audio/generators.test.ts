import { beforeEach, describe, expect, it } from "vitest";
import { createRng, type Rng } from "../../src/core/random";
import type { MusicCtx, Win } from "../../src/core/music";
import { buildKeyCtx, degToSemi, toMidi } from "../../src/core/music";
import type { NoteReceiver } from "../../src/audio/types";
import type { UnitHost } from "../../src/audio/unit";
import { HarmonyUnit } from "../../src/audio/generators/harmony";
import {
  HARMONY_MODELS,
  harmonyModelById,
  harmonyModelIndex,
} from "../../src/audio/generators/harmonyModels";
import { MelodyUnit } from "../../src/audio/generators/melody";
import { PedalUnit } from "../../src/audio/generators/pedal";
import { ChoraleUnit } from "../../src/audio/generators/chorale";
import { ClockUnit } from "../../src/audio/generators/clock";
import { KeyUnit } from "../../src/audio/generators/key";
import { defaultParams } from "../../src/graph/spec";
import { PRESETS } from "../../src/graph/presets";

function fakeHost(): UnitHost & { pulses: [string, number, number][] } {
  const pulses: [string, number, number][] = [];
  return {
    audio: {} as AudioContext,
    master: {} as GainNode,
    noise: {} as AudioBuffer,
    pulse: (id, start, end) => pulses.push([id, start, end]),
    pulses,
  };
}

function fakeSink(): NoteReceiver & { notes: [number, number, number, number][] } {
  const notes: [number, number, number, number][] = [];
  return { notes, noteOn: (m, t, d, v) => notes.push([m, t, d, v]) };
}

const windowOf = (b0: number, b1: number, t0 = 0): Win => ({
  t0,
  t1: t0 + (b1 - b0) * 0.5,
  b0,
  b1,
  bpm: 120,
});

const keyCtx = (root = 2, mode = 0): MusicCtx => buildKeyCtx(root, mode);

describe("ClockUnit", () => {
  it("adopts its bpm parameter", () => {
    const clock = new ClockUnit(fakeHost(), "c", { ...defaultParams("clock"), bpm: 90 });
    expect(clock.getTransport().bpm).toBe(90);
  });

  it("reports a beat pulse once running", () => {
    const clock = new ClockUnit(fakeHost(), "c", defaultParams("clock"));
    // First step sets time to now + 0.15s; query exactly on the downbeat.
    clock.getTransport().step(0, 1);
    expect(clock.customLevel(0.15)).toBeCloseTo(1, 6);
  });

  it("is silent before the transport starts", () => {
    const clock = new ClockUnit(fakeHost(), "c", defaultParams("clock"));
    expect(clock.customLevel(0)).toBe(0);
  });
});

describe("KeyUnit", () => {
  it("exposes the configured key", () => {
    const key = new KeyUnit(fakeHost(), "k", { ...defaultParams("key"), root: 4, mode: 1 });
    expect(key.getContext().root).toBe(4);
    expect(key.getContext().modeName).toBe("Эолийский");
  });
});

describe("HarmonyUnit", () => {
  let host: ReturnType<typeof fakeHost>;
  let harmony: HarmonyUnit;

  beforeEach(() => {
    host = fakeHost();
    harmony = new HarmonyUnit(host, "h", defaultParams("harmony"), { rng: createRng(1) });
    harmony.contextSource = { getContext: () => keyCtx() };
  });

  it("fills the requested window with chords", () => {
    harmony.run(windowOf(0, 16));
    expect(harmony.getSegments().length).toBeGreaterThan(0);
    for (const segment of harmony.getSegments()) {
      expect(segment.end).toBeGreaterThan(segment.start);
      expect(segment.semis.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("emits activity pulses for scheduled chords", () => {
    harmony.run(windowOf(0, 12));
    expect(host.pulses.length).toBeGreaterThan(0);
  });

  it("is deterministic for a fixed seed", () => {
    const a = new HarmonyUnit(fakeHost(), "h", defaultParams("harmony"), { rng: createRng(5) });
    const b = new HarmonyUnit(fakeHost(), "h", defaultParams("harmony"), { rng: createRng(5) });
    a.contextSource = b.contextSource = { getContext: () => keyCtx() };
    a.run(windowOf(0, 24));
    b.run(windowOf(0, 24));
    expect(a.getSegments().map((s) => s.name)).toEqual(b.getSegments().map((s) => s.name));
  });

  it("resets its segment history", () => {
    harmony.run(windowOf(0, 16));
    harmony.reset();
    expect(harmony.getSegments()).toHaveLength(0);
  });

  it("delegates to upstream context before any chord exists", () => {
    const ctx = harmony.getContext();
    expect(ctx.chordAt(0).name).toBeTruthy();
  });

  it("exposes the active model by id", () => {
    expect(harmony.harmonyModel.id).toBe("markov");
    harmony.setParams({ ...defaultParams("harmony"), model: 1 });
    expect(harmony.harmonyModel.id).toBe("functional");
    harmony.setParams({ ...defaultParams("harmony"), model: 2 });
    expect(harmony.harmonyModel.id).toBe("drone");
  });
});

describe("Harmony models", () => {
  const runModel = (modelId: number, beats: number, seed = 1) => {
    const harmony = new HarmonyUnit(
      fakeHost(),
      "h",
      { ...defaultParams("harmony"), model: modelId },
      { rng: createRng(seed) },
    );
    harmony.contextSource = { getContext: () => keyCtx() };
    harmony.run(windowOf(0, beats));
    return harmony.getSegments();
  };

  it("markov keeps every segment inside the window and names chords", () => {
    const segments = runModel(0, 16);
    expect(segments.length).toBeGreaterThan(0);
    for (const s of segments) {
      expect(s.end).toBeGreaterThan(s.start);
      expect(s.name).toMatch(/^[A-G](#|b)?/);
    }
  });

  it("functional stays on tonic, subdominant and dominant degrees", () => {
    const segments = runModel(1, 32);
    expect(segments.length).toBeGreaterThan(0);
    // Functional degrees used by the model: 0 (I), 3 (IV), 4 (V).
    for (const s of segments) {
      expect([0, 3, 4]).toContain(s.degree);
    }
  });

  it("drone holds long segments and changes rarely", () => {
    const segments = runModel(2, 48);
    expect(segments.length).toBeGreaterThan(0);
    // Drone segments are long: at least 6 beats each.
    for (const s of segments) {
      expect(s.end - s.start).toBeGreaterThanOrEqual(6);
    }
    // Adjacent segments usually stay on the same degree.
    let changes = 0;
    for (let i = 1; i < segments.length; i += 1) {
      if (segments[i].degree !== segments[i - 1].degree) changes += 1;
    }
    expect(changes).toBeLessThan(segments.length);
  });

  it("every model is deterministic for a fixed seed", () => {
    for (const modelId of [0, 1, 2]) {
      const a = runModel(modelId, 24, 7);
      const b = runModel(modelId, 24, 7);
      expect(a.map((s) => s.name)).toEqual(b.map((s) => s.name));
    }
  });

  it("model lookup round-trips id <-> index", () => {
    for (const [index, model] of HARMONY_MODELS.entries()) {
      expect(harmonyModelIndex(model.id)).toBe(index);
      expect(harmonyModelById(model.id).id).toBe(model.id);
    }
    expect(harmonyModelIndex("missing")).toBe(0);
    expect(harmonyModelById("missing").id).toBe("markov");
  });
});

describe("MelodyUnit", () => {
  it("emits notes into its sinks", () => {
    const melody = new MelodyUnit(fakeHost(), "m", defaultParams("melody"), { rng: createRng(2) });
    const sink = fakeSink();
    melody.contextSource = { getContext: () => keyCtx() };
    melody.sinks.push(sink);
    melody.run(windowOf(0, 40));
    expect(sink.notes.length).toBeGreaterThan(0);
    for (const [midi, time, duration, velocity] of sink.notes) {
      expect(Number.isFinite(midi)).toBe(true);
      expect(time).toBeGreaterThanOrEqual(0);
      expect(duration).toBeGreaterThan(0);
      expect(velocity).toBeGreaterThan(0);
    }
  });

  it("schedules in ascending time order", () => {
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      { ...defaultParams("melody"), rest: 0 },
      { rng: createRng(3) },
    );
    const sink = fakeSink();
    melody.contextSource = { getContext: () => keyCtx() };
    melody.sinks.push(sink);
    melody.run(windowOf(0, 60));
    const times = sink.notes.map((n) => n[1]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  const renderMelody = (contour: number, seed: number, chunk: number) => {
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      {
        ...defaultParams("melody"),
        contour,
        density: 0.7,
        memory: 0.7,
      },
      { rng: createRng(seed) },
    );
    const sink = fakeSink();
    melody.contextSource = { getContext: () => keyCtx() };
    melody.sinks.push(sink);
    for (let beat = 0; beat < 256; beat += chunk) {
      melody.run(windowOf(beat, Math.min(256, beat + chunk), beat * 0.5));
    }
    return sink.notes;
  };

  it("is reproducible for every contour and independent of scheduler window size", () => {
    for (const contour of [0, 1, 2, 3]) {
      const first = renderMelody(contour, 42, 4);
      expect(first.length).toBeGreaterThan(10);
      expect(renderMelody(contour, 42, 8)).toEqual(first);
      expect(renderMelody(contour, 42, 4)).toEqual(first);
      expect(renderMelody(contour, 43, 4)).not.toEqual(first);
      for (const [midi, time, duration, velocity] of first) {
        expect(midi).toBeGreaterThanOrEqual(0);
        expect(midi).toBeLessThanOrEqual(127);
        expect(
          Number.isFinite(time) && Number.isFinite(duration) && Number.isFinite(velocity),
        ).toBe(true);
        expect(duration).toBeGreaterThan(0);
      }
    }
  });

  it("produces distinct contours with the same seed", () => {
    const smooth = renderMelody(1, 11, 4).map(([midi]) => midi);
    const arc = renderMelody(2, 11, 4).map(([midi]) => midi);
    const leaps = renderMelody(3, 11, 4).map(([midi]) => midi);
    expect(smooth).not.toEqual(arc);
    expect(smooth).not.toEqual(leaps);
    expect(arc).not.toEqual(leaps);
  });

  it("produces more large melodic intervals in leap mode than in smooth mode across seeds", () => {
    const score = (contour: number) => {
      let large = 0;
      let total = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const notes = renderMelody(contour, seed, 4);
        for (let i = 1; i < notes.length; i++) {
          if (Math.abs(notes[i][0] - notes[i - 1][0]) >= 5) large++;
          total++;
        }
      }
      return large / total;
    };
    expect(score(3)).toBeGreaterThan(score(1));
  });

  it("switches contour after the currently queued phrase, even with full memory", () => {
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      { ...defaultParams("melody"), contour: 1, memory: 1 },
      { rng: createRng(8) },
    );
    const sink = fakeSink();
    melody.contextSource = { getContext: () => keyCtx() };
    melody.sinks.push(sink);
    melody.run(windowOf(0, 1));
    const internals = melody as unknown as { motifs: unknown[]; queue: unknown[] };
    expect(internals.motifs.length).toBeGreaterThan(0);
    const queued = internals.queue.slice();
    melody.setParams({ ...defaultParams("melody"), contour: 3, memory: 1 });
    expect(internals.motifs).toHaveLength(0);
    expect(internals.queue).toEqual(queued);
    for (let beat = 1; beat < 80; beat += 4) melody.run(windowOf(beat, beat + 4, beat * 0.5));
    expect(internals.motifs.length).toBeGreaterThan(0);
  });

  it("gives even, dotted and reverse-dotted phrases distinct, bounded rhythmic patterns", () => {
    for (const rhythm of [1, 2, 3]) {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        { ...defaultParams("melody"), rhythm, memory: 1 },
        { rng: createRng(31) },
      );
      melody.contextSource = { getContext: () => keyCtx() };
      melody.run(windowOf(0, 0.01));
      const steps = (
        melody as unknown as { motifs: { steps: { duration: number }[] }[] }
      ).motifs.at(-1)!.steps;
      expect(steps.length).toBeGreaterThanOrEqual(3);
      const durations = steps.map((step) => step.duration);
      if (rhythm === 1) {
        expect(durations.slice(0, -1).every((duration) => duration === durations[0])).toBe(true);
        expect(durations.at(-1)).toBe(durations[0] * 2);
      } else if (rhythm === 2) {
        expect(durations[0]).toBe(durations[1] * 3);
        expect(durations.at(-1)).toBe(durations[1] * 4);
      } else {
        expect(durations[1]).toBe(durations[0] * 3);
        expect(durations.at(-1)).toBe(durations[0] * 4);
      }
      for (let i = 0; i < durations.length - 1; i++) {
        if (rhythm !== 1) expect(durations[i]).toBe(durations[i % 2]);
      }
      expect(durations.every((duration) => duration >= 0.25 && duration <= 8)).toBe(true);
    }
  });

  it("keeps rhythm reproducible across scheduling windows and changes it at the next phrase", () => {
    for (const rhythm of [0, 1, 2, 3]) {
      const renderRhythm = (chunk: number) => {
        const melody = new MelodyUnit(
          fakeHost(),
          "m",
          { ...defaultParams("melody"), rhythm, density: 0.8 },
          { rng: createRng(15) },
        );
        const sink = fakeSink();
        melody.contextSource = { getContext: () => keyCtx() };
        melody.sinks.push(sink);
        for (let beat = 0; beat < 128; beat += chunk)
          melody.run(windowOf(beat, beat + chunk, beat * 0.5));
        return sink.notes;
      };
      expect(renderRhythm(4)).toEqual(renderRhythm(8));
    }
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      { ...defaultParams("melody"), memory: 1 },
      { rng: createRng(8) },
    );
    melody.contextSource = { getContext: () => keyCtx() };
    melody.run(windowOf(0, 0.01));
    const state = melody as unknown as { queue: unknown[]; motifs: unknown[] };
    const queued = state.queue.slice();
    melody.setParams({ ...defaultParams("melody"), memory: 1, rhythm: 3 });
    expect(state.queue).toEqual(queued);
    expect(state.motifs).toHaveLength(0);
    for (let beat = 1; beat < 100 && state.motifs.length === 0; beat += 1) {
      melody.run(windowOf(beat, beat + 1, beat * 0.5));
    }
    const motifs = state.motifs as { steps: { duration: number }[] }[];
    const durations = motifs[0].steps.map((step) => step.duration);
    expect(durations[1]).toBe(durations[0] * 3);
    expect(durations.at(-1)).toBe(durations[0] * 4);
  });

  it("adds internal rests without silencing anchors or consecutive steps", () => {
    for (const phraseGaps of [0, 1]) {
      for (let seed = 1; seed <= 12; seed++) {
        const melody = new MelodyUnit(
          fakeHost(),
          "m",
          { ...defaultParams("melody"), phraseGaps, rhythm: 1 },
          { rng: createRng(seed) },
        );
        const sink = fakeSink();
        melody.contextSource = { getContext: () => keyCtx() };
        melody.sinks.push(sink);
        melody.run(windowOf(0, 0.01));
        const state = melody as unknown as {
          queue: { rest: boolean; anchor: boolean; duration: number }[];
          motifs: { steps: { duration: number }[] }[];
        };
        const queue = state.queue.slice();
        expect(sink.notes).toHaveLength(1);
        expect(queue.at(-1)?.anchor).toBe(true);
        expect(queue.at(-1)?.rest).toBe(false);
        expect(queue.every((note, i) => !note.rest || i === 0 || !queue[i - 1].rest)).toBe(true);
        expect(queue.some((note) => note.rest)).toBe(phraseGaps === 1);
        const phraseEnd = state.motifs.at(-1)!.steps.reduce((sum, step) => sum + step.duration, 0);
        melody.run(windowOf(0.01, phraseEnd, 0.005));
        expect(sink.notes).toHaveLength(1 + queue.filter((note) => !note.rest).length);
        expect(sink.notes.at(-1)![1]).toBeLessThan(phraseEnd * 0.5);
      }
    }
  });

  it("applies changes to internal rests on the next phrase and stays seeded across windows", () => {
    const renderGaps = (chunk: number) => {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        { ...defaultParams("melody"), phraseGaps: 0.7 },
        { rng: createRng(22) },
      );
      const sink = fakeSink();
      melody.contextSource = { getContext: () => keyCtx() };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 128; beat += chunk)
        melody.run(windowOf(beat, beat + chunk, beat * 0.5));
      return sink.notes;
    };
    expect(renderGaps(4)).toEqual(renderGaps(8));
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      { ...defaultParams("melody"), phraseGaps: 0 },
      { rng: createRng(9) },
    );
    melody.contextSource = { getContext: () => keyCtx() };
    melody.run(windowOf(0, 0.01));
    const state = melody as unknown as { queue: { rest: boolean }[] };
    const queued = state.queue.slice();
    melody.setParams({ ...defaultParams("melody"), phraseGaps: 1 });
    expect(state.queue).toEqual(queued);
    expect(state.queue.some((note) => note.rest)).toBe(false);
    for (let beat = 0.01; beat < 100; beat += 1) {
      melody.run(windowOf(beat, beat + 1, beat * 0.5));
      if (state.queue.some((note) => note.rest)) return;
    }
    throw new Error("new phrases did not include internal rests");
  });

  it("uses the chord at each note beat when chord support is full", () => {
    const scale = [0, 2, 3, 5, 7, 8, 10];
    const chordAt = (beat: number) => ({
      degree: 0,
      name: "test",
      start: Math.floor(beat / 4) * 4,
      end: Math.floor(beat / 4) * 4 + 4,
      semis: Math.floor(beat / 4) % 2 === 0 ? [0, 3, 7] : [5, 8, 0],
    });
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      { ...defaultParams("melody"), chordTones: 1, phraseGaps: 0, density: 0.8 },
      { rng: createRng(14) },
    );
    const sink = fakeSink();
    melody.contextSource = { getContext: () => ({ root: 2, scale, modeName: "test", chordAt }) };
    melody.sinks.push(sink);
    for (let beat = 0; beat < 128; beat += 4) melody.run(windowOf(beat, beat + 4, beat * 0.5));
    expect(sink.notes.length).toBeGreaterThan(20);
    const chordsUsed = new Set<number>();
    for (const [midi, time] of sink.notes) {
      const beat = time * 2;
      chordsUsed.add(Math.floor(beat / 4) % 2);
      const pitchClass = (((midi - 2) % 12) + 12) % 12;
      expect(chordAt(beat).semis.map((semi) => ((semi % 12) + 12) % 12)).toContain(pitchClass);
    }
    expect(chordsUsed.size).toBe(2);
  });

  it("only adds optional chord support to interior sounding notes", () => {
    for (const chordTones of [0, 1]) {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        { ...defaultParams("melody"), chordTones, phraseGaps: 0 },
        { rng: createRng(25) },
      );
      melody.contextSource = { getContext: () => keyCtx() };
      melody.run(windowOf(0, 0.01));
      const queue = (melody as unknown as { queue: { anchor: boolean; harmonic: boolean }[] })
        .queue;
      expect(queue.some((note) => !note.anchor)).toBe(true);
      expect(
        queue.filter((note) => !note.anchor).every((note) => note.harmonic === (chordTones === 1)),
      ).toBe(true);
      expect(queue.at(-1)?.harmonic).toBe(true);
    }
  });

  it("can reuse and transform an older motif instead of only the latest phrase", () => {
    let motifSelections = 0;
    const rng: Rng = {
      next: () => 0.6,
      range: (min, max) => (min + max) / 2,
      int: (min) => min,
      pick: (items) => items[0],
      weighted<T>(items: readonly (readonly [T, number])[]): T {
        if (typeof items[0][0] === "object") {
          motifSelections++;
          return items[0][0]; // Select the older of the two motifs.
        }
        return items.find(([value]) => value === 0)?.[0] ?? items[0][0];
      },
    };
    const melody = new MelodyUnit(
      fakeHost(),
      "m",
      {
        ...defaultParams("melody"),
        memory: 1,
        octave: 4,
        range: 16,
        evolve: 0,
        phraseGaps: 0,
        chordTones: 0,
      },
      { rng },
    );
    const state = melody as unknown as {
      motifs: { start: number; steps: { delta: number; duration: number }[] }[];
      compose: (beat: number) => void;
    };
    state.motifs = [
      {
        start: 25,
        steps: [
          { delta: 0, duration: 1 },
          { delta: 2, duration: 1 },
          { delta: 1, duration: 2 },
        ],
      },
      {
        start: 34,
        steps: [
          { delta: 0, duration: 1 },
          { delta: -1, duration: 1 },
          { delta: -2, duration: 2 },
        ],
      },
    ];
    state.compose(0);
    expect(motifSelections).toBe(1);
    expect(state.motifs.at(-1)?.start).toBe(25);
    expect(state.motifs.at(-1)?.steps.map((step) => step.delta)).toEqual([0, -2, -1]);
  });

  it("limits motif memory and clears incompatible motifs when the contour changes", () => {
    const params = { ...defaultParams("melody"), memory: 1 };
    const melody = new MelodyUnit(fakeHost(), "m", params, { rng: createRng(26) });
    melody.contextSource = { getContext: () => keyCtx() };
    for (let beat = 0; beat < 240; beat += 4) melody.run(windowOf(beat, beat + 4, beat * 0.5));
    const state = melody as unknown as { motifs: unknown[]; queue: unknown[] };
    expect(state.motifs).toHaveLength(4);
    const queue = state.queue.slice();
    melody.setParams({ ...params, contour: 3 });
    expect(state.motifs).toHaveLength(0);
    expect(state.queue).toEqual(queue);
  });

  it("shapes phrase velocity without changing notes, timing, or seeded choices", () => {
    const render = (expression: number, chunk: number) => {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        {
          ...defaultParams("melody"),
          expression,
          phraseGaps: 0,
          density: 0.8,
        },
        { rng: createRng(37) },
      );
      const sink = fakeSink();
      melody.contextSource = { getContext: () => keyCtx() };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 128; beat += chunk)
        melody.run(windowOf(beat, beat + chunk, beat * 0.5));
      return sink.notes;
    };
    const plain = render(0, 4);
    const shaped = render(1, 4);
    expect(shaped).toEqual(render(1, 8));
    expect(shaped.map((note) => note.slice(0, 3))).toEqual(plain.map((note) => note.slice(0, 3)));
    expect(shaped.map((note) => note[3])).not.toEqual(plain.map((note) => note[3]));
    expect(plain.every((note) => note[3] >= 0.55 && note[3] < 0.95)).toBe(true);
    expect(shaped.every((note) => note[3] >= 0.65 && note[3] <= 0.95)).toBe(true);
    expect(shaped[0][3]).toBeCloseTo(0.65);
    expect(shaped[1][3]).toBeGreaterThan(shaped[0][3]);
  });

  it("applies accent changes to the next phrase, not the queued notes", () => {
    const params = { ...defaultParams("melody"), expression: 0, phraseGaps: 0 };
    const melody = new MelodyUnit(fakeHost(), "m", params, { rng: createRng(12) });
    melody.contextSource = { getContext: () => keyCtx() };
    melody.run(windowOf(0, 0.01));
    const state = melody as unknown as { queue: { expressionAmount: number }[] };
    const queued = state.queue.slice();
    melody.setParams({ ...params, expression: 1 });
    expect(state.queue).toEqual(queued);
    expect(state.queue.every((note) => note.expressionAmount === 0)).toBe(true);
    for (let beat = 0.01; beat < 100; beat += 1) {
      melody.run(windowOf(beat, beat + 1, beat * 0.5));
      if (state.queue.some((note) => note.expressionAmount === 1)) return;
    }
    throw new Error("new phrase did not use the accent setting");
  });

  it("shortens interior note gates without changing phrase onsets, pitch, or randomness", () => {
    const render = (articulation: number, chunk: number) => {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        {
          ...defaultParams("melody"),
          articulation,
          phraseGaps: 0.4,
          density: 0.8,
        },
        { rng: createRng(39) },
      );
      const sink = fakeSink();
      melody.contextSource = { getContext: () => keyCtx() };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 128; beat += chunk)
        melody.run(windowOf(beat, beat + chunk, beat * 0.5));
      return sink.notes;
    };
    const legato = render(0, 4);
    const short = render(1, 4);
    expect(short).toEqual(render(1, 8));
    expect(short.map(([pitch, time, , velocity]) => [pitch, time, velocity])).toEqual(
      legato.map(([pitch, time, , velocity]) => [pitch, time, velocity]),
    );
    expect(short.some((note, i) => note[2] < legato[i][2])).toBe(true);
    expect(short.every((note, i) => note[2] <= legato[i][2] && note[2] > 0)).toBe(true);
  });

  it("preserves anchor gates and samples articulation when composing the phrase", () => {
    const params = { ...defaultParams("melody"), articulation: 1, phraseGaps: 0, rhythm: 1 };
    const melody = new MelodyUnit(fakeHost(), "m", params, { rng: createRng(18) });
    const sink = fakeSink();
    melody.contextSource = { getContext: () => keyCtx() };
    melody.sinks.push(sink);
    melody.run(windowOf(0, 0.01));
    const state = melody as unknown as {
      queue: { duration: number; gate: number; anchor: boolean }[];
      motifs: { steps: { duration: number }[] }[];
    };
    const queue = state.queue.slice();
    expect(queue.filter((note) => !note.anchor).length).toBeGreaterThan(0);
    expect(
      queue.filter((note) => !note.anchor).every((note) => Math.abs(note.gate - 0.55) < 1e-12),
    ).toBe(true);
    expect(queue.at(-1)?.gate).toBe(0.97);
    const steps = state.motifs.at(-1)!.steps;
    expect(sink.notes[0][2]).toBeCloseTo(steps[0].duration * 0.5 * 0.97);
    melody.setParams({ ...params, articulation: 0 });
    expect(state.queue).toEqual(queue);
    const phraseEnd = steps.reduce((sum, step) => sum + step.duration, 0);
    melody.run(windowOf(0.01, phraseEnd, 0.005));
    expect(sink.notes).toHaveLength(steps.length);
    queue.forEach((note, index) =>
      expect(sink.notes[index + 1][2]).toBeCloseTo(note.duration * 0.5 * note.gate),
    );
    for (let beat = phraseEnd; beat < phraseEnd + 100; beat += 1) {
      melody.run(windowOf(beat, beat + 1, beat * 0.5));
      if (state.queue.length > 0) {
        expect(state.queue.every((note) => note.gate === 0.97)).toBe(true);
        return;
      }
    }
    throw new Error("next phrase was not composed");
  });

  it("bridges nearby phrase endings when an in-range chord tone is available", () => {
    const scale = [0, 2, 4, 5, 7, 9, 11];
    const first = (end: number, chordSemis: number[], low = 24, high = 38, reset = false) => {
      const melody = new MelodyUnit(fakeHost(), "m", defaultParams("melody"), {
        rng: createRng(1),
      });
      const sink = fakeSink();
      melody.sinks.push(sink);
      melody.contextSource = {
        getContext: () => ({
          root: 0,
          scale,
          modeName: "test",
          chordAt: () => ({ degree: 0, name: "test", start: 0, end: 100, semis: chordSemis }),
        }),
      };
      const state = melody as unknown as {
        previousEnding: { degree: number; end: number } | null;
        queue: {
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
        }[];
      };
      state.previousEnding = { degree: 28, end };
      if (reset) melody.reset();
      state.queue = [
        {
          degree: Math.min(high, 36),
          duration: 1,
          gate: 0.97,
          anchor: true,
          first: true,
          last: false,
          low,
          high,
          harmonic: true,
          rest: false,
          expression: 0.65,
          expressionAmount: 0,
        },
      ];
      melody.run(windowOf(10, 10.1, 5));
      return sink.notes[0][0];
    };
    expect(first(8, [0])).toBe(toMidi(0, degToSemi(scale, 28), 0));
    expect(first(1, [0])).toBe(toMidi(0, degToSemi(scale, 35), 0));
    expect(first(8, [0], 24, 38, true)).toBe(toMidi(0, degToSemi(scale, 35), 0));
    // If the nearby intersection has no chord tone, retain harmony within the range.
    expect(first(8, [9], 32, 33)).toBe(toMidi(0, degToSemi(scale, 33), 0));
    // If the chord has no scale tone at all, retain the original in-range degree.
    expect(first(8, [1], 24, 38)).toBe(toMidi(0, degToSemi(scale, 36), 0));
  });

  it("uses the actual snapped ending of the previous phrase for the next bridge", () => {
    const scale = [0, 2, 4, 5, 7, 9, 11];
    const melody = new MelodyUnit(fakeHost(), "m", defaultParams("melody"), { rng: createRng(4) });
    melody.contextSource = {
      getContext: () => ({
        root: 0,
        scale,
        modeName: "test",
        chordAt: () => ({ degree: 0, name: "test", start: 0, end: 100, semis: [0] }),
      }),
    };
    const sink = fakeSink();
    melody.sinks.push(sink);
    type Q = {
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
    };
    const state = melody as unknown as {
      queue: Q[];
      previousEnding: { degree: number; end: number } | null;
      nextBeat: number;
    };
    const note: Q = {
      degree: 29,
      duration: 1,
      gate: 0.97,
      anchor: true,
      first: false,
      last: true,
      low: 24,
      high: 38,
      harmonic: true,
      rest: false,
      expression: 0.65,
      expressionAmount: 0,
    };
    state.queue = [note];
    melody.run(windowOf(0, 0.1));
    expect(state.previousEnding).toEqual({ degree: 28, end: 1 });
    state.nextBeat = 2;
    state.queue = [{ ...note, degree: 36, first: true, last: false }];
    melody.run(windowOf(2, 2.1, 1));
    expect(sink.notes[1][0]).toBe(sink.notes[0][0]);
  });

  it("keeps snapped notes inside the configured range over changing chords", () => {
    const scale = [0, 2, 4, 5, 7, 9, 11];
    const allowed = new Set(
      Array.from({ length: 5 }, (_, i) => toMidi(0, degToSemi(scale, 26 + i), 0)),
    );
    for (let seed = 1; seed <= 12; seed++) {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        { ...defaultParams("melody"), range: 4, octave: 4, evolve: 0, chordTones: 1 },
        { rng: createRng(seed) },
      );
      const sink = fakeSink();
      melody.contextSource = {
        getContext: () => ({
          root: 0,
          scale,
          modeName: "test",
          chordAt: (beat) => ({
            degree: 0,
            name: "test",
            start: 0,
            end: 1000,
            semis: Math.floor(beat / 4) % 2 ? [5, 9, 0] : [0, 4, 7],
          }),
        }),
      };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 256; beat += 4) melody.run(windowOf(beat, beat + 4, beat * 0.5));
      expect(sink.notes.length).toBeGreaterThan(10);
      expect(sink.notes.every(([midi]) => allowed.has(midi))).toBe(true);
    }
  });

  it("generates distinct reproducible phrases from the factory melody settings", () => {
    const renderPreset = (index: number, chunk: number) => {
      const graph = PRESETS[index].build();
      const params = graph.nodes.find((node) => node.type === "melody")!.params;
      const melody = new MelodyUnit(fakeHost(), "m", params, { rng: createRng(45) });
      const sink = fakeSink();
      melody.contextSource = { getContext: () => keyCtx() };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 256; beat += chunk)
        melody.run(windowOf(beat, beat + chunk, beat * 0.5));
      return sink.notes;
    };
    const notes = PRESETS.map((_, i) => renderPreset(i, 4));
    notes.forEach((phrase, i) => {
      expect(phrase.length).toBeGreaterThan(10);
      expect(phrase).toEqual(renderPreset(i, 8));
      expect(
        phrase.every(([pitch, time, duration, velocity]) =>
          [pitch, time, duration, velocity].every(Number.isFinite),
        ),
      ).toBe(true);
    });
    expect(notes[0]).not.toEqual(notes[1]);
    expect(notes[1]).not.toEqual(notes[2]);
    expect(notes[0]).not.toEqual(notes[2]);
  });

  it("keeps a seeded reference sequence across all melody rhythm modes", () => {
    const sequences = [0, 1, 2, 3].map((rhythm) => {
      const melody = new MelodyUnit(
        fakeHost(),
        "m",
        {
          ...defaultParams("melody"),
          rhythm,
          contour: 0,
          memory: 0.7,
          phraseGaps: 0.3,
          chordTones: 0.6,
          expression: 0.4,
          articulation: 0.3,
        },
        { rng: createRng(109) },
      );
      const sink = fakeSink();
      melody.contextSource = { getContext: () => keyCtx() };
      melody.sinks.push(sink);
      for (let beat = 0; beat < 128; beat += 4) melody.run(windowOf(beat, beat + 4, beat * 0.5));
      return sink.notes.map((note) => note.map((value) => Number(value.toFixed(6))));
    });
    expect(sequences).toMatchSnapshot();
  });

  it("does nothing without an upstream context", () => {
    const melody = new MelodyUnit(fakeHost(), "m", defaultParams("melody"));
    const sink = fakeSink();
    melody.sinks.push(sink);
    melody.run(windowOf(0, 40));
    expect(sink.notes).toHaveLength(0);
  });
});

describe("PedalUnit", () => {
  const run = (params: Record<string, number>) => {
    const sink = fakeSink();
    const pedal = new PedalUnit(fakeHost(), "p", { ...defaultParams("pedal"), ...params });
    pedal.contextSource = { getContext: () => keyCtx() };
    pedal.sinks.push(sink);
    pedal.run(windowOf(0, 32));
    return sink.notes;
  };

  it("plays a bass note per chord", () => {
    const notes = run({ mode: 0 });
    expect(notes.length).toBeGreaterThan(0);
  });

  it("plays a fifth above the root in bass mode", () => {
    const notes = run({ mode: 0, fifth: 1 });
    const intervals = notes
      .map((n, i) => (i % 2 === 1 ? n[0] - notes[i - 1][0] : 0))
      .filter(Boolean);
    expect(intervals.every((interval) => interval === 7)).toBe(true);
  });

  it("supports tonic and pulse modes", () => {
    expect(run({ mode: 1 }).length).toBeGreaterThan(0);
    expect(run({ mode: 2 }).length).toBeGreaterThan(0);
  });
});

describe("ChoraleUnit", () => {
  it("voices the requested number of parts", () => {
    const sink = fakeSink();
    const chorale = new ChoraleUnit(
      fakeHost(),
      "c",
      { ...defaultParams("chorale"), voices: 4 },
      { rng: createRng(4) },
    );
    chorale.contextSource = { getContext: () => keyCtx() };
    chorale.sinks.push(sink);
    chorale.run(windowOf(0, 16));
    expect(sink.notes.length % 4).toBe(0);
    expect(sink.notes.length).toBeGreaterThan(0);
  });

  it("keeps voices inside a sane register", () => {
    const sink = fakeSink();
    const chorale = new ChoraleUnit(fakeHost(), "c", defaultParams("chorale"), {
      rng: createRng(6),
    });
    chorale.contextSource = { getContext: () => keyCtx() };
    chorale.sinks.push(sink);
    chorale.run(windowOf(0, 24));
    for (const [midi] of sink.notes) {
      expect(midi).toBeGreaterThan(24);
      expect(midi).toBeLessThan(96);
    }
  });
});
