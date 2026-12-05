import { beforeEach, describe, expect, it } from "vitest";
import { createRng } from "../../src/core/random";
import type { MusicCtx, Win } from "../../src/core/music";
import { buildKeyCtx } from "../../src/core/music";
import type { NoteReceiver } from "../../src/audio/types";
import type { UnitHost } from "../../src/audio/unit";
import { HarmonyUnit } from "../../src/audio/generators/harmony";
import { MelodyUnit } from "../../src/audio/generators/melody";
import { PedalUnit } from "../../src/audio/generators/pedal";
import { ChoraleUnit } from "../../src/audio/generators/chorale";
import { ClockUnit } from "../../src/audio/generators/clock";
import { KeyUnit } from "../../src/audio/generators/key";
import { defaultParams } from "../../src/graph/spec";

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
