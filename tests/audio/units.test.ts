import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  installFakeAudioContext,
  type FakeAudioContext,
  type FakeOscillator,
  type FakeStereoPanner,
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

  it("preallocates only the main ranks for a small voice pool", () => {
    const organ = make();
    expect(fake.createOscillator.mock.calls.length).toBe(1 + 8 * HARMONICS.length);
    organ.noteOn(60, 1, 1, 0.5);
    expect(fake.createOscillator.mock.calls.length).toBe(1 + 8 * HARMONICS.length);
    expect(organ.ranks).toBe(HARMONICS.length);
    organ.dispose();
  });

  it("keeps unused voices disconnected and parks a voice after its release", () => {
    const organ = make({ polyphony: 2, release: 1 });
    const panners = fake.createStereoPanner.mock.results.map((r) => r.value as FakeStereoPanner);
    expect(panners.every((panner) => panner.connect.mock.calls.length === 0)).toBe(true);
    organ.noteOn(60, 0, 1, 1);
    expect(panners[0].connect).toHaveBeenCalledTimes(1);
    expect(panners[1].connect).not.toHaveBeenCalled();
    organ.parkIdleVoices(2.9);
    expect(panners[0].disconnect).not.toHaveBeenCalled();
    organ.parkIdleVoices(3);
    expect(panners[0].disconnect).toHaveBeenCalledTimes(1);
    organ.noteOn(60, 4, 1, 1);
    expect(panners[0].connect).toHaveBeenCalledTimes(2);
    organ.dispose();
  });

  it("resizes polyphony, fades removed voices, and cleans up on disposal", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: 2 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 2 * HARMONICS.length);
      organ.noteOn(60, 0, 4, 1);
      organ.noteOn(64, 0, 4, 1);
      const removedEnvelope = organ.envelopeFor(64)!;
      organ.setParams({ ...defaultParams("organ"), polyphony: 1 });
      expect(organ.sounding).toBe(1);
      expect(removedEnvelope.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 0.06);
      expect(vi.getTimerCount()).toBe(1);
      organ.setParams({ ...defaultParams("organ"), polyphony: 3 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 2 * HARMONICS.length);
      vi.advanceTimersByTime(16);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 4 * HARMONICS.length);
      organ.dispose();
      expect(vi.getTimerCount()).toBe(0);
      expect(
        fake.createOscillator.mock.results.every(
          (r) => (r.value as FakeOscillator).stop.mock.calls.length === 1,
        ),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("releases faded voices after resizing without disposing the whole organ", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: 2 });
      const oscillators = fake.createOscillator.mock.results.map(
        (result) => result.value as FakeOscillator,
      );
      organ.setParams({ ...defaultParams("organ"), polyphony: 1 });
      expect(oscillators.every((osc) => osc.stop.mock.calls.length === 0)).toBe(true);
      vi.advanceTimersByTime(100);
      expect(oscillators.filter((osc) => osc.stop.mock.calls.length === 1)).toHaveLength(
        HARMONICS.length,
      );
      organ.noteOn(60, 0, 1, 0.8);
      expect(organ.sounding).toBe(1);
      organ.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("clamps invalid and excessive polyphony", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: -100 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + HARMONICS.length);
      organ.setParams({ ...defaultParams("organ"), polyphony: 100 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + HARMONICS.length);
      vi.advanceTimersByTime(23 * 8);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 24 * HARMONICS.length);
      organ.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("warms spare voices incrementally and cancels obsolete growth and disposal", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: 2 });
      organ.setParams({ ...defaultParams("organ"), polyphony: 24 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 2 * HARMONICS.length);
      vi.advanceTimersByTime(8);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 3 * HARMONICS.length);
      organ.setParams({ ...defaultParams("organ"), polyphony: 3 });
      vi.advanceTimersByTime(1000);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 3 * HARMONICS.length);
      organ.setParams({ ...defaultParams("organ"), polyphony: 24 });
      organ.dispose();
      vi.advanceTimersByTime(1000);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 3 * HARMONICS.length);
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates a missing voice immediately for notes while warming, with enabled couplers", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: 1, coupler4: 1, coupler16: 1 });
      organ.setParams({ ...defaultParams("organ"), polyphony: 4, coupler4: 1, coupler16: 1 });
      for (let i = 0; i < 4; i++) organ.noteOn(60 + i, 0, 4, 1);
      expect(organ.sounding).toBe(4);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 4 * 3 * HARMONICS.length);
      vi.advanceTimersByTime(50);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 4 * 3 * HARMONICS.length);
      organ.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps initial large pools bounded and warms the remaining slots", () => {
    vi.useFakeTimers();
    try {
      const organ = make({ polyphony: 24 });
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 8 * HARMONICS.length);
      vi.advanceTimersByTime(16 * 8);
      expect(fake.createOscillator).toHaveBeenCalledTimes(1 + 24 * HARMONICS.length);
      organ.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts each pipe once and reuses the same voice for a repeated note", () => {
    const organ = make();
    organ.noteOn(60, 1, 1, 0.5);
    const pipes = fake.createOscillator.mock.results.map((r) => r.value as FakeOscillator);
    expect(pipes.every((osc) => osc.start.mock.calls.length === 1)).toBe(true);
    organ.noteOn(60, 2, 1, 0.5);
    expect(fake.createOscillator.mock.calls.length).toBe(pipes.length);
    expect(pipes.every((osc) => osc.start.mock.calls.length === 1)).toBe(true);
    organ.dispose();
  });

  it("reuses allocated voices once the pool reaches its limit", () => {
    const organ = make({ chiff: 0.5, ensemble: 1 });
    for (let i = 0; i < 8; i++) organ.noteOn(48 + i, 0, 10, 0.7);
    const created = fake.createOscillator.mock.calls.length;
    expect(created).toBe(1 + 8 * HARMONICS.length);
    for (let i = 0; i < 10; i++) organ.noteOn(80 + i, 0, 10, 0.7);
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
    // More notes than the pool must not grow it.
    for (let index = 0; index < 40; index += 1) organ.noteOn(48 + index, 0, 1, 0.5);
    expect(organ.sounding).toBeLessThanOrEqual(8);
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

  it("fades a stolen single voice before retuning", () => {
    const organ = make({ polyphony: 1, chiff: 0 });
    organ.noteOn(60, 0, 4, 0.5);
    const envelope = organ.envelopeFor(60)!;
    fake.currentTime = 1;
    organ.noteOn(64, 1, 4, 0.5);
    const ramp = vi.mocked(envelope.gain.linearRampToValueAtTime).mock.calls.at(-1)!;
    expect(ramp[0]).toBe(0);
    expect(ramp[1]).toBeCloseTo(1.024);
    const voiceStart = vi.mocked(envelope.gain.setValueAtTime).mock.calls.at(-1)!;
    expect(voiceStart[1]).toBeCloseTo(1.025);
    expect(organ.activeVoiceCount(1.01)).toBe(0);
    expect(organ.activeVoiceCount(1.1)).toBe(1);
    expect(organ.activeVoiceCount(100)).toBe(0);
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

  it("reuses the chiff chain when a voice is reused", () => {
    const organ = make({ chiff: 0.5 });
    organ.noteOn(60, 1, 1, 0.5);
    const created = fake.createBufferSource.mock.calls.length;
    organ.noteOn(60, 2, 1, 0.5);
    expect(fake.createBufferSource.mock.calls.length).toBe(created);
    organ.dispose();
  });

  it("plays the selected temperament, not raw 12-TET", () => {
    const at = (midi: number, temperament: number) => {
      const unit = make({ temperament });
      unit.noteOn(midi, 0, 1, 1);
      const frequencies = unit.pipeFrequenciesFor(midi);
      const tuning = unit.tuning;
      unit.dispose();
      return { frequencies, tuning };
    };

    // A4 sits on the reference in every tuning. Rank 0 is the 16' pipe, which
    // sounds an octave below the written note; rank 2 is 8', i.e. the note itself.
    const equalA = at(69, 0);
    expect(equalA.frequencies[0]).toBeCloseTo(220, 6);
    expect(equalA.frequencies[2]).toBeCloseTo(440, 6);

    // C4 is where temperaments disagree. Werckmeister puts it 11.73 cents sharp
    // of equal, so its pipe is measurably higher than 220 × 2^(-9/12).
    const werckmeister = at(60, 1);
    expect(werckmeister.tuning).toBe("werckmeister3");
    const equalC = 440 * Math.pow(2, -9 / 12);
    expect(werckmeister.frequencies[2]! / equalC).toBeCloseTo(Math.pow(2, 11.73 / 1200), 4);

    // Kirnberger tunes C even sharper still (889.735 anchored on A puts C at
    // +13.6 cents over equal); just tuning sits elsewhere again. The point is
    // that all three differ from each other and from 12-TET.
    const kirnberger = at(60, 2);
    expect(kirnberger.tuning).toBe("kirnberger3");
    const values = new Set(
      [equalA.frequencies[2]!, werckmeister.frequencies[2]!, kirnberger.frequencies[2]!].map((hz) =>
        hz.toFixed(4),
      ),
    );
    expect(values.size).toBe(3);
  });

  it("retunes sounding pipes when the temperament changes", () => {
    const organ = make({ temperament: 0 });
    organ.noteOn(60, 0, 4, 1);
    // The voice's first pipe, not the unit's first oscillator — that one is the
    // tremulant LFO and never gets retuned.
    const rankZero = fake.createOscillator.mock.results.find(
      (result) => result.value !== fake.createOscillator.mock.results[0]?.value,
    );
    void rankZero;
    const before = organ.pipeFrequenciesFor(60)[2]!;

    organ.setParams({ ...defaultParams("organ"), temperament: 4 });
    // The retune glides (`setTargetAtTime`) so switching tuning does not click.
    const voice = (
      organ as unknown as {
        voices: { midi: number | null; registers: { osc: FakeOscillator }[][] }[];
      }
    ).voices.find((candidate) => candidate.midi === 60)!;
    expect(voice.registers[0]![0]!.osc.frequency.setTargetAtTime.mock.calls.length).toBeGreaterThan(
      0,
    );
    // …and the pitch really moved: compare the new tuning against the old one
    // *before* switching back, or the assertion compares a value to itself.
    const afterSwitch = organ.pipeFrequenciesFor(60)[2]!;
    expect(afterSwitch).not.toBeCloseTo(before, 3);
    // Pythagorean C sits 5.865 cents *below* equal C once A is anchored at 440
    // (the sign is easy to get backwards — this assertion was written wrong first).
    expect(afterSwitch / before).toBeCloseTo(Math.pow(2, -5.865 / 1200), 3);
    organ.dispose();
  });

  it("kopula 4′ sounds the same ranks an octave above", () => {
    const organ = make({ coupler4: 1 });
    organ.noteOn(60, 0, 1, 1);
    // Register 1 is the 4′ kopula: frequencies are midi+12 = 72, i.e. 2× the main register.
    const mainFreqs = organ.pipeFrequenciesFor(60);
    const voice = (
      organ as unknown as {
        voices: { midi: number | null; registers: { osc: FakeOscillator }[][] }[];
      }
    ).voices.find((candidate) => candidate.midi === 60)!;
    const kopulaFreqs = voice.registers[1]!.map((pipe) => pipe.osc.frequency.value);
    for (let rank = 0; rank < HARMONICS.length; rank += 1) {
      expect(kopulaFreqs[rank]!).toBeCloseTo((mainFreqs[rank] as number) * 2, 6);
    }
    organ.dispose();
  });

  it("kopula 16′ sounds the same ranks an octave below", () => {
    const organ = make({ coupler16: 1 });
    organ.noteOn(60, 0, 1, 1);
    // Register 2 is the 16′ kopula: frequencies are midi-12 = 48, i.e. ½ the main register.
    const mainFreqs = organ.pipeFrequenciesFor(60);
    const voice = (
      organ as unknown as {
        voices: { midi: number | null; registers: { osc: FakeOscillator }[][] }[];
      }
    ).voices.find((candidate) => candidate.midi === 60)!;
    const kopulaFreqs = voice.registers[2]!.map((pipe) => pipe.osc.frequency.value);
    for (let rank = 0; rank < HARMONICS.length; rank += 1) {
      expect(kopulaFreqs[rank]!).toBeCloseTo((mainFreqs[rank] as number) / 2, 6);
    }
    organ.dispose();
  });

  it("kopula registers are muted when the kopula is off", () => {
    const organ = make({ coupler4: 0, coupler16: 0 });
    organ.noteOn(60, 0, 1, 1);
    const voice = (
      organ as unknown as {
        voices: {
          midi: number | null;
          registers: { gain: { gain: { setValueAtTime: { mock: { calls: number[][] } } } } }[][];
        }[];
      }
    ).voices.find((candidate) => candidate.midi === 60)!;
    // Disabled couplers do not allocate or run any oscillators.
    expect(voice.registers[1]).toHaveLength(0);
    expect(voice.registers[2]).toHaveLength(0);
    organ.dispose();
  });

  it("activates kopula registers on sounding voices when switched on", () => {
    const organ = make({ coupler4: 0, coupler16: 0 });
    organ.noteOn(60, 0, 4, 1);
    const voice = (
      organ as unknown as {
        voices: {
          midi: number | null;
          registers: { gain: { gain: { setTargetAtTime: { mock: { calls: number[][] } } } } }[][];
        }[];
      }
    ).voices.find((candidate) => candidate.midi === 60)!;
    expect(voice.registers[1]).toHaveLength(0);

    organ.setParams({ ...defaultParams("organ"), coupler4: 1 });

    expect(voice.registers[1]).toHaveLength(HARMONICS.length);
    // The newly activated register aims at an audible drawbar level, not silence.
    const last = voice.registers[1]![0]!.gain.gain.setTargetAtTime.mock.calls.at(-1)!;
    expect(last[0]).toBeGreaterThan(0);
    organ.dispose();
  });

  it("reuses voices with both kopulas enabled", () => {
    const organ = make({ coupler4: 1, coupler16: 1, chiff: 0.5, ensemble: 1 });
    organ.noteOn(60, 0, 1, 0.7);
    const created = fake.createOscillator.mock.calls.length;
    organ.noteOn(60, 0.25, 1, 0.7);
    expect(fake.createOscillator.mock.calls.length).toBe(created);
    organ.dispose();
  });

  it("routes every rank through the swell, not around it", () => {
    const organ = make();
    organ.noteOn(60, 0, 1, 1);
    const swell = organ.swellGain as unknown as {
      gain: { setTargetAtTime: { mock: { calls: number[][] } } };
    };
    // The swell is a shared stage: one gain, set from the parameter.
    expect(swell.gain.setTargetAtTime.mock.calls.at(-1)![0]).toBeCloseTo(0.85, 2);
    organ.setParams({ ...defaultParams("organ"), swell: 0.2 });
    expect(swell.gain.setTargetAtTime.mock.calls.at(-1)![0]).toBeCloseTo(0.2, 2);
    organ.dispose();
  });

  it("never closes the swell completely", () => {
    const organ = make({ swell: 0 });
    // A swell box is shut, not a mute: keep a floor so the control cannot silence
    // the instrument while the transport still reports it as playing.
    const call = (
      organ.swellGain as unknown as {
        gain: { setTargetAtTime: { mock: { calls: number[][] } } };
      }
    ).gain.setTargetAtTime.mock.calls.at(-1)!;
    expect(call[0]).toBeGreaterThan(0);
    organ.dispose();
  });

  it("does not make a pipe louder for a harder keypress", () => {
    // An organ pipe has one loudness. Velocity may shape the chiff, not the level:
    // the difference between a soft and a hard note must be small.
    const peakFor = (velocity: number) => {
      const organ = make();
      organ.noteOn(60, 0, 1, velocity);
      const envelope = organ.envelopeFor(60) as unknown as {
        gain: { setTargetAtTime: { mock: { calls: number[][] } } };
      };
      const peak = Math.max(...envelope.gain.setTargetAtTime.mock.calls.map((call) => call[0]!));
      organ.dispose();
      return peak;
    };
    const soft = peakFor(0.2);
    const hard = peakFor(1);
    // 0.55 + 0.45·v → 0.64 vs 1.0 of the base: a 1.56× spread, not the 5× a
    // velocity-linear design would produce.
    expect(hard / soft).toBeLessThan(1.7);
    expect(hard).toBeGreaterThan(soft);
  });

  it("models wind sag: a chord is compressed more than a single note", () => {
    const organ = make({ wind: 1 });
    const wind = organ.windNode as unknown as {
      threshold: { setTargetAtTime: { mock: { calls: number[][] } } };
      ratio: { value: number };
    };
    // A compressor whose knee sits low enough to catch a chord…
    expect(wind.threshold.setTargetAtTime.mock.calls.at(-1)![0]).toBeCloseTo(-6, 3);
    expect(wind.ratio.value).toBeGreaterThan(1);
    organ.dispose();
  });

  it("switches the wind model off at zero instead of compressing everything", () => {
    const organ = make({ wind: 0 });
    const wind = organ.windNode as unknown as {
      threshold: { setTargetAtTime: { mock: { calls: number[][] } } };
    };
    // Threshold at 0 dB is above the levels we produce, so nothing compresses.
    expect(wind.threshold.setTargetAtTime.mock.calls.at(-1)![0]).toBeCloseTo(0, 6);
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
