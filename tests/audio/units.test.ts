import { beforeEach, describe, expect, it } from "vitest";
import { installFakeAudioContext, type FakeAudioContext } from "../fakes/audioContext";
import {
  buildImpulseResponse,
  DelayUnit,
  FilterUnit,
  ReverbUnit,
} from "../../src/audio/units/effects";
import { OrganUnit } from "../../src/audio/units/organ";
import { OutputUnit } from "../../src/audio/units/output";
import { defaultParams } from "../../src/graph/spec";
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

describe("OrganUnit", () => {
  it("builds a periodic wave from drawbars", () => {
    const organ = new OrganUnit(host, "o", defaultParams("organ"), { rng: createRng(1) });
    expect(fake.createPeriodicWave).toHaveBeenCalled();
    organ.noteOn(60, 1, 2, 0.8);
    expect(fake.createOscillator).toHaveBeenCalled();
  });

  it("schedules oscillators with start/stop times", () => {
    const organ = new OrganUnit(host, "o", defaultParams("organ"), { rng: createRng(2) });
    organ.noteOn(60, 2, 1, 0.5);
    const osc = fake.createOscillator.mock.results.at(-1)!.value as {
      start: { mock: { calls: number[][] } };
      stop: { mock: { calls: number[][] } };
    };
    expect(osc.start.mock.calls[0][0]).toBeGreaterThanOrEqual(2);
    expect(osc.stop.mock.calls[0][0]).toBeGreaterThan(osc.start.mock.calls[0][0]);
  });

  it("clamps start time to the current context time", () => {
    const organ = new OrganUnit(host, "o", defaultParams("organ"), { rng: createRng(3) });
    fake.currentTime = 10;
    organ.noteOn(60, 1, 1, 0.5);
    const osc = fake.createOscillator.mock.results.at(-1)!.value as {
      start: { mock: { calls: number[][] } };
    };
    expect(osc.start.mock.calls[0][0]).toBe(10);
  });

  it("adds a chiff transient when enabled", () => {
    const organ = new OrganUnit(
      host,
      "o",
      { ...defaultParams("organ"), chiff: 0.5 },
      { rng: createRng(4) },
    );
    const before = fake.createBufferSource.mock.calls.length;
    organ.noteOn(60, 1, 1, 0.5);
    expect(fake.createBufferSource.mock.calls.length).toBeGreaterThan(before);
  });

  it("tracks active voices and reports activity", () => {
    const organ = new OrganUnit(host, "o", defaultParams("organ"), { rng: createRng(5) });
    organ.noteOn(60, 1, 1, 0.5);
    expect(organ.customLevel()).toBeGreaterThanOrEqual(0);
    organ.dispose();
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
