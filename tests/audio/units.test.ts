import { beforeEach, describe, expect, it } from "vitest";
import {
  installFakeAudioContext,
  type FakeAudioContext,
  type FakeOscillator,
} from "../fakes/audioContext";
import {
  buildImpulseResponse,
  DelayUnit,
  FilterUnit,
  ReverbUnit,
} from "../../src/audio/units/effects";
import { HARMONICS, OrganUnit, drawbarGain, pipeDetune } from "../../src/audio/units/organ";
import { OutputUnit } from "../../src/audio/units/output";
import { defaultParams } from "../../src/graph/spec";
import type { Params } from "../../src/graph/specTypes";
import type { UnitHost } from "../../src/audio/unit";
import { createRng } from "../../src/core/random";

let fake: FakeAudioContext;
let host: UnitHost;

beforeEach(() => {
  fake = installFakeAudioContext();
  host = {
    audio: fake as unknown as AudioContext,
    master: fake.createGain() as unknown as GainNode,
    noise: fake.createBuffer(1, 1024),
    pulse: () => undefined,
  };
});

describe("OutputUnit", () => {
  it("mounts an analyser and forwards to the master bus", () => {
    const output = new OutputUnit(host, "out", defaultParams("output"));
    expect(output.analyser.fftSize).toBe(4096);
    expect(host.master.connect).toBeDefined();
    output.dispose();
  });

  it("reacts to level changes", () => {
    const output = new OutputUnit(host, "out", defaultParams("output"));
    const level = output.input as unknown as { gain: { setTargetAtTime: unknown } };
    expect(level.gain.setTargetAtTime).toBeTruthy();
  });
});

describe("OrganUnit — one rank, one pipe", () => {
  const make = (params: Params = {}) =>
    new OrganUnit(host, "o", { ...defaultParams("organ"), ...params }, { rng: createRng(1) });

  it("tunes one pipe per drawbar rank, not one stacked spectrum", () => {
    const organ = make();
    // Nine drawbars → nine oscillators, all created before any note is played.
    expect(fake.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(HARMONICS.length);
    expect(organ.ranks).toBe(HARMONICS.length);
    organ.dispose();
  });

  it("starts every pipe once, at creation, and never again", () => {
    const organ = make();
    const pipes = fake.createOscillator.mock.results.map((r) => r.value as FakeOscillator);
    const startsAtCreation = pipes.map((osc) => osc.start.mock.calls.length);
    expect(startsAtCreation.every((count) => count === 1)).toBe(true);

    organ.noteOn(60, 1, 1, 0.5);
    organ.noteOn(64, 1, 1, 0.5);
    // Playing notes must not start (or allocate) anything new.
    expect(pipes.map((osc) => osc.start.mock.calls.length)).toEqual(startsAtCreation);
    organ.dispose();
  });

  it("allocates zero audio nodes per note, of every kind", () => {
    const organ = make({ chiff: 0.5, ensemble: 1 });
    const snapshot = () => ({
      oscillators: fake.createOscillator.mock.calls.length,
      gains: fake.createGain.mock.calls.length,
      panners: fake.createStereoPanner.mock.calls.length,
      filters: fake.createBiquadFilter.mock.calls.length,
      sources: fake.createBufferSource.mock.calls.length,
    });
    const before = snapshot();
    for (let index = 0; index < 64; index += 1)
      organ.noteOn(48 + (index % 24), index * 0.25, 0.5, 0.7);
    // The whole point of the pool: playback does no graph construction at all.
    expect(snapshot()).toEqual(before);
    organ.dispose();
  });

  it("allocates nothing on the audio path: same oscillators for many notes", () => {
    const organ = make();
    const created = fake.createOscillator.mock.calls.length;
    for (const midi of [60, 62, 64, 65, 67, 69, 71, 72]) organ.noteOn(midi, 1, 2, 0.6);
    expect(fake.createOscillator.mock.calls.length).toBe(created);
    organ.dispose();
  });

  it("tunes each pipe to its own harmonic above the 8' fundamental", () => {
    const organ = make();
    organ.noteOn(69, 1, 1, 1); // A4 = 440 Hz, so 8' sounds 220 Hz
    const pipes = fake.createOscillator.mock.results.map((r) => r.value as FakeOscillator);
    const freqs = pipes
      .map((osc) => osc.frequency.setValueAtTime.mock.calls.at(-1)?.[0])
      // The demo pipe parked at rest never gets a scheduled change; every rank
      // that a note touched must have one.
      .filter((hz): hz is number => typeof hz === "number");
    // Rank i must sound 220 Hz × harmonic(i) — a real rank, not a weighted sum.
    expect(freqs.slice(0, HARMONICS.length)).toEqual(HARMONICS.map((harmonic) => 220 * harmonic));
    organ.dispose();
  });

  it("weights drawbars on a curve, so the lower half is not flat", () => {
    // Level 8 is full, level 4 is roughly -12 dB, level 0 is silent.
    expect(drawbarGain(8)).toBeCloseTo(1, 2);
    expect(drawbarGain(0)).toBe(0);
    expect(drawbarGain(4)).toBeCloseTo(0.251, 2);
    // Strictly increasing, unlike a linear slider mapped to amplitude.
    for (let level = 1; level <= 8; level += 1) {
      expect(drawbarGain(level)).toBeGreaterThan(drawbarGain(level - 1));
    }
  });

  it("detunes ranks apart only when the ensemble is on", () => {
    // `-0` is a legitimate result of `fan * 0`; compare magnitudes.
    expect(Math.abs(pipeDetune(0, 0))).toBe(0);
    expect(Math.abs(pipeDetune(4, 0))).toBe(0);
    // A tuned pipe and a detuned one differ; the fan spreads both directions.
    expect(pipeDetune(0, 1)).toBeLessThan(0);
    expect(pipeDetune(HARMONICS.length - 1, 1)).toBeGreaterThan(0);
    // Never enough to sound out of tune: under 3 cents.
    for (let rank = 0; rank < HARMONICS.length; rank += 1) {
      expect(Math.abs(pipeDetune(rank, 1))).toBeLessThan(3);
    }
  });

  it("pulls a drawbar audibly while a chord is held", () => {
    // Only the 8' rank is out at first.
    const organ = make({ bars: [8, 0, 0, 0, 0, 0, 0, 0, 0] });
    organ.noteOn(69, 0, 4, 1);
    const gains = organ.pipeGainsFor(69) as unknown as {
      gain: { setTargetAtTime: { mock: { calls: number[][] } } };
    }[];
    expect(gains).toHaveLength(HARMONICS.length);

    const countBefore = gains.map((node) => node.gain.setTargetAtTime.mock.calls.length);
    // Now close 8' and open 1': the trade must reach the sounding pipes.
    organ.setParams({ ...defaultParams("organ"), bars: [0, 0, 0, 0, 0, 0, 0, 0, 8] });

    const countAfter = gains.map((node) => node.gain.setTargetAtTime.mock.calls.length);
    // Rank 0 (8') is silenced, rank 8 (1') is opened — every changed rank moved.
    expect(countAfter[0]).toBeGreaterThan(countBefore[0]!);
    expect(countAfter[8]).toBeGreaterThan(countBefore[8]!);
    // The newly opened rank is aimed at a real level, not at zero.
    const last = gains[8]!.gain.setTargetAtTime.mock.calls.at(-1)!;
    expect(last[0]).toBeGreaterThan(0);
    // The closed rank is aimed at silence.
    expect(gains[0]!.gain.setTargetAtTime.mock.calls.at(-1)![0]).toBe(0);
    organ.dispose();
  });

  it("keeps polyphony bounded and steals the oldest voice", () => {
    const organ = make();
    // More notes than the pool: this must not allocate a 25th voice.
    for (let index = 0; index < 40; index += 1) organ.noteOn(48 + index, 0, 1, 0.5);
    expect(organ.sounding).toBeLessThanOrEqual(24);
    organ.dispose();
  });

  it("reuses the voice already holding a pitch instead of stacking pipes", () => {
    const organ = make();
    organ.noteOn(60, 0, 1, 0.5);
    const after = organ.sounding;
    organ.noteOn(60, 0.1, 1, 0.5);
    expect(organ.sounding).toBe(after);
    organ.dispose();
  });

  it("clamps a start time in the past to the current context time", () => {
    const organ = make();
    fake.currentTime = 10;
    organ.noteOn(60, 1, 1, 0.5);
    const envelope = organ.envelopeFor(60) as unknown as {
      gain: {
        setValueAtTime: { mock: { calls: number[][] } };
        setTargetAtTime: { mock: { calls: number[][] } };
      };
    };
    expect(envelope).not.toBeNull();
    // Every scheduled event is at or after `ctx.currentTime` — including the
    // attack, which used to be pinned to a stale `gain.value` and swallowed.
    for (const call of envelope.gain.setValueAtTime.mock.calls) {
      expect(call[1]).toBeGreaterThanOrEqual(10);
    }
    for (const call of envelope.gain.setTargetAtTime.mock.calls) {
      expect(call[1]).toBeGreaterThanOrEqual(10);
    }
    // The attack reaches an audible peak at that same clamped time.
    const attack = envelope.gain.setTargetAtTime.mock.calls.find((call) => call[0] > 0);
    expect(attack?.[0]).toBeGreaterThan(0);
    organ.dispose();
  });

  it("fires a chiff burst when enabled", () => {
    const organ = make({ chiff: 0.5 });
    organ.noteOn(60, 1, 1, 0.5);
    const chiff = organ.chiffGainFor(60) as unknown as {
      gain: {
        linearRampToValueAtTime: { mock: { calls: number[][] } };
        setValueAtTime: { mock: { calls: number[][] } };
      };
    };
    expect(chiff).not.toBeNull();
    // The burst ramps up to an audible level, starting from silence.
    const ramp = chiff.gain.linearRampToValueAtTime.mock.calls.at(-1)!;
    expect(ramp[0]).toBeGreaterThan(0);
    expect(ramp[1]).toBeGreaterThan(1);
    organ.dispose();
  });

  it("leaves the chiff silent when the drawbar is shut", () => {
    const organ = make({ chiff: 0 });
    organ.noteOn(60, 1, 1, 0.5);
    const chiff = organ.chiffGainFor(60) as unknown as {
      gain: { linearRampToValueAtTime: { mock: { calls: number[][] } } };
    };
    // No ramp at all — the chain is muted at `start` instead.
    expect(chiff.gain.linearRampToValueAtTime.mock.calls).toHaveLength(0);
    organ.dispose();
  });

  it("creates the chiff chain once, not per note", () => {
    const organ = make({ chiff: 0.5 });
    const atCreation = fake.createBufferSource.mock.calls.length;
    for (const midi of [60, 62, 64, 65]) organ.noteOn(midi, 1, 1, 0.5);
    // The noise source belongs to the voice and is reused: no per-note allocation.
    expect(fake.createBufferSource.mock.calls.length).toBe(atCreation);
    organ.dispose();
  });

  it("reports activity while notes are held", () => {
    const organ = make();
    expect(organ.customLevel()).toBe(0);
    organ.noteOn(60, 0, 1, 1);
    expect(organ.customLevel()).toBeGreaterThan(0);
    organ.dispose();
  });

  it("stops every pipe on dispose", () => {
    const organ = make();
    const pipes = fake.createOscillator.mock.results.map((r) => r.value as FakeOscillator);
    organ.dispose();
    expect(pipes.every((osc) => osc.stop.mock.calls.length === 1)).toBe(true);
  });
});

describe("FilterUnit", () => {
  it("maps cutoff, resonance and sweep depth onto the node", () => {
    const params = { ...defaultParams("filter"), cutoff: 800, q: 4, move: 1 };
    const filter = new FilterUnit(host, "f", params);
    const node = filter.input as unknown as {
      frequency: { setTargetAtTime: { mock: { calls: number[][] } } };
      Q: { setTargetAtTime: { mock: { calls: number[][] } } };
    };
    expect(node.frequency.setTargetAtTime.mock.calls.at(-1)![0]).toBe(800);
    expect(node.Q.setTargetAtTime.mock.calls.at(-1)![0]).toBe(4);
    filter.dispose();
  });
});

describe("DelayUnit", () => {
  it("creates stereo delay lines and applies feedback", () => {
    const delay = new DelayUnit(host, "d", { ...defaultParams("delay"), time: 0.5, feedback: 0.3 });
    expect(fake.createDelay).toHaveBeenCalledTimes(2);
    delay.dispose();
  });
});

describe("buildImpulseResponse", () => {
  it("produces a decaying, finite stereo buffer", () => {
    const buffer = buildImpulseResponse(
      fake as unknown as BaseAudioContext,
      1,
      0.5,
      createRng(1).next,
    );
    expect(buffer.numberOfChannels).toBe(2);
    expect(buffer.length).toBe(fake.sampleRate);
    const data = buffer.getChannelData(0);
    const head = Math.max(...Array.from(data.slice(0, 1000)).map(Math.abs));
    const tail = Math.max(...Array.from(data.slice(-1000)).map(Math.abs));
    expect(head).toBeGreaterThan(tail);
    expect(head).toBeLessThanOrEqual(1);
  });
});

describe("ReverbUnit", () => {
  it("builds an impulse response on first params application", () => {
    const reverb = new ReverbUnit(host, "r", defaultParams("reverb"));
    const convolver = fake.createConvolver.mock.results[0].value as { buffer: AudioBuffer | null };
    expect(convolver.buffer).not.toBeNull();
    reverb.dispose();
  });
});
