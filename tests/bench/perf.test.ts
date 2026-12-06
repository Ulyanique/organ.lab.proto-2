import { describe, expect, it } from "vitest";
import { createRng } from "../../src/core/random";
import { patchReducer } from "../../src/graph/actions";
import { buildDefaultGraph } from "../../src/graph/presets";
import { buildKeyCtx } from "../../src/core/music";
import type { UnitHost } from "../../src/audio/unit";
import { HarmonyUnit } from "../../src/audio/generators/harmony";
import { MelodyUnit } from "../../src/audio/generators/melody";
import type { FakeAudioContext } from "../fakes/audioContext";
import { installFakeAudioContext } from "../fakes/audioContext";
import { OrganUnit } from "../../src/audio/units/organ";
import { defaultParams } from "../../src/graph/spec";
import { buildImpulseResponse } from "../../src/audio/units/effects";

const ITERATIONS = 1000;

/** Minimal host for unit construction without real AudioContext. */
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

describe("benchmark: patchReducer (reconcile)", () => {
  it("measures per-action time over N iterations", () => {
    const graph = buildDefaultGraph();
    const start = performance.now();
    for (let i = 0; i < ITERATIONS; i += 1) {
      patchReducer(graph, { type: "node/params", id: "clock", patch: { bpm: 60 + i } });
    }
    const elapsedMs = performance.now() - start;
    const perActionMs = elapsedMs / ITERATIONS;
    // eslint-disable-next-line no-console
    console.log(
      `bench patchReducer: ${elapsedMs.toFixed(2)} ms total, ${perActionMs.toFixed(3)} ms per action (N=${ITERATIONS})`,
    );
    expect(perActionMs).toBeLessThan(1); // each action well under 1 ms
  });
});

describe("benchmark: HarmonyUnit.run", () => {
  const ctx = buildKeyCtx(2, 0);
  const win = {
    t0: 0,
    t1: 8,
    b0: 0,
    b1: 32,
    bpm: 60,
  };

  it("measures chord generation per run", () => {
    const harmony = new HarmonyUnit(fakeHost(), "h", defaultParams("harmony"), {
      rng: createRng(1),
    });
    harmony.contextSource = { getContext: () => ctx };
    const start = performance.now();
    for (let i = 0; i < ITERATIONS; i += 1) {
      harmony.run(win);
    }
    const elapsedMs = performance.now() - start;
    const perRunMs = elapsedMs / ITERATIONS;
    // eslint-disable-next-line no-console
    console.log(
      `bench HarmonyUnit.run: ${elapsedMs.toFixed(2)} ms total, ${perRunMs.toFixed(3)} ms per run (N=${ITERATIONS})`,
    );
    expect(perRunMs).toBeLessThan(1);
  });
});

describe("benchmark: MelodyUnit.run", () => {
  const ctx = buildKeyCtx(2, 0);
  const win = {
    t0: 0,
    t1: 8,
    b0: 0,
    b1: 64,
    bpm: 60,
  };

  it("measures note generation per run", () => {
    const melody = new MelodyUnit(fakeHost(), "m", defaultParams("melody"), { rng: createRng(2) });
    melody.contextSource = { getContext: () => ctx };
    const start = performance.now();
    for (let i = 0; i < ITERATIONS; i += 1) {
      melody.run(win);
    }
    const elapsedMs = performance.now() - start;
    const perRunMs = elapsedMs / ITERATIONS;
    // eslint-disable-next-line no-console
    console.log(
      `bench MelodyUnit.run: ${elapsedMs.toFixed(2)} ms total, ${perRunMs.toFixed(3)} ms per run (N=${ITERATIONS})`,
    );
    expect(perRunMs).toBeLessThan(1);
  });
});

describe("benchmark: OrganUnit voice pool", () => {
  let fake: FakeAudioContext;

  beforeEach(() => {
    fake = installFakeAudioContext();
  });

  it("measures voice pool creation", () => {
    const host: UnitHost = {
      audio: fake as unknown as AudioContext,
      master: fake.createGain() as unknown as GainNode,
      noise: fake.createBuffer(1, 1024),
      pulse: () => undefined,
    };
    const organ = new OrganUnit(host, "o", defaultParams("organ"), { rng: createRng(3) });
    const voices = organ.sounding; // 0 until notes played
    const start = performance.now();
    for (let i = 0; i < ITERATIONS; i += 1) {
      organ.noteOn(60 + (i % 24), i * 0.01, 0.5, 0.7);
    }
    const elapsedMs = performance.now() - start;
    const perNoteMs = elapsedMs / ITERATIONS;
    // eslint-disable-next-line no-console
    console.log(
      `bench OrganUnit.noteOn: ${elapsedMs.toFixed(2)} ms total, ${perNoteMs.toFixed(3)} ms per note (N=${ITERATIONS}), voices=${voices}`,
    );
    expect(perNoteMs).toBeLessThan(0.5);
    organ.dispose();
  });
});

describe("benchmark: buildImpulseResponse", () => {
  let fake: FakeAudioContext;

  beforeEach(() => {
    fake = installFakeAudioContext();
  });

  it("measures IR generation time", () => {
    const irIterations = 100;
    const start = performance.now();
    for (let i = 0; i < irIterations; i += 1) {
      const rng = createRng(4);
      buildImpulseResponse(fake as unknown as BaseAudioContext, 2, 2, () => rng.next());
    }
    const elapsedMs = performance.now() - start;
    const perIrMs = elapsedMs / irIterations;
    // eslint-disable-next-line no-console
    console.log(
      `bench buildImpulseResponse: ${elapsedMs.toFixed(2)} ms total, ${perIrMs.toFixed(3)} ms per IR (N=${irIterations})`,
    );
    expect(perIrMs).toBeLessThan(15); // 2-second stereo IR, well under 15 ms even under load
  }, 15000);
});
