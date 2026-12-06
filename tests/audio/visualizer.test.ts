import { beforeEach, describe, expect, it } from "vitest";
import { VisualizerUnit } from "../../src/audio/units/visualizer";
import { OutputUnit } from "../../src/audio/units/output";
import {
  installFakeAudioContext,
  type FakeAudioContext,
  type FakeGain,
} from "../fakes/audioContext";
import type { UnitHost } from "../../src/audio/unit";

let fake: FakeAudioContext;
let host: UnitHost;
beforeEach(() => {
  fake = installFakeAudioContext();
  host = {
    audio: fake as unknown as AudioContext,
    master: fake.createGain() as unknown as GainNode,
    noise: fake.createBuffer(1, 1024),
    pulse: () => {},
  };
});

describe("visual audio nodes", () => {
  it("passes audio unchanged and has a muted pull for a disconnected tap", () => {
    const unit = new VisualizerUnit(host, "v", {});
    expect(unit.input).toBe(unit.analyser);
    expect(unit.output).toBe(unit.analyser);
    const silent = fake.createGain.mock.results.at(-1)!.value as FakeGain;
    expect(silent.gain.value).toBe(0);
    expect(unit.analyser.connect).toHaveBeenCalledWith(silent);
    expect(silent.connect).toHaveBeenCalledWith(host.master);
    unit.dispose();
    expect(silent.disconnect).toHaveBeenCalled();
  });

  it("keeps the output analyser in the audible path", () => {
    const output = new OutputUnit(host, "out", { level: 0.7 });
    const level = output.input as unknown as FakeGain;
    const compressor = fake.createDynamicsCompressor.mock.results[0].value;
    expect(level.connect).toHaveBeenCalledWith(output.analyser);
    expect(output.analyser.connect).toHaveBeenCalledWith(compressor);
    expect(compressor.connect).toHaveBeenCalledWith(host.master);
    output.dispose();
    expect(output.analyser.disconnect).toHaveBeenCalled();
  });
});
