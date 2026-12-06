/**
 * A tiny, dependency-free Web Audio fake.
 *
 * Only the surface the engine actually touches is implemented, which keeps the
 * audio tests fast and lets us assert on scheduling calls without a browser.
 */
import { vi } from "vitest";

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn((value: number) => {
    this.value = value;
    return this;
  });
  setTargetAtTime = vi.fn((value: number) => {
    this.value = value;
    return this;
  });
  linearRampToValueAtTime = vi.fn((value: number) => {
    this.value = value;
    return this;
  });
  exponentialRampToValueAtTime = vi.fn(() => this);
  cancelScheduledValues = vi.fn(() => this);
}

class FakeNode {
  readonly connections: FakeNode[] = [];
  connect = vi.fn((target: FakeNode) => {
    this.connections.push(target);
    return target;
  });
  disconnect = vi.fn();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeBiquad extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
  detune = new FakeParam();
}

class FakeDelay extends FakeNode {
  delayTime = new FakeParam();
}

class FakeStereoPanner extends FakeNode {
  pan = new FakeParam();
}

class FakeOscillator extends FakeNode {
  type = "sine";
  frequency = new FakeParam();
  detune = new FakeParam();
  start = vi.fn();
  stop = vi.fn();
  onended: (() => void) | null = null;
  setPeriodicWave = vi.fn();
}

class FakeAnalyser extends FakeNode {
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  frequencyBinCount = 1024;
  getByteFrequencyData = vi.fn();
  getFloatTimeDomainData = vi.fn();
}

class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
}

class FakeConvolver extends FakeNode {
  buffer: AudioBuffer | null = null;
}

class FakeBufferSource extends FakeNode {
  buffer: AudioBuffer | null = null;
  start = vi.fn();
  stop = vi.fn();
  onended: (() => void) | null = null;
}

export class FakeAudioContext {
  currentTime = 0;
  sampleRate = 44100;
  state: AudioContextState = "suspended";
  destination = new FakeGain();
  resume = vi.fn(() => {
    this.state = "running";
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = "suspended";
    return Promise.resolve();
  });

  createGain = vi.fn(() => new FakeGain());
  createBiquadFilter = vi.fn(() => new FakeBiquad());
  createOscillator = vi.fn(() => new FakeOscillator());
  createStereoPanner = vi.fn(() => new FakeStereoPanner());
  createDelay = vi.fn(() => new FakeDelay());
  createConvolver = vi.fn(() => new FakeConvolver());
  createDynamicsCompressor = vi.fn(() => new FakeCompressor());
  createAnalyser = vi.fn(() => new FakeAnalyser());
  createBufferSource = vi.fn(() => new FakeBufferSource());

  createPeriodicWave = vi.fn(() => ({}));

  createBuffer = vi.fn((channels: number, length: number) => {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate: this.sampleRate,
      getChannelData: (channel: number) => data[channel],
    } as unknown as AudioBuffer;
  });
}

/** Install a fresh fake on `window` and return it. */
export function installFakeAudioContext(): FakeAudioContext {
  const ctx = new FakeAudioContext();
  (window as unknown as { AudioContext: unknown }).AudioContext = function AudioContextCtor() {
    return ctx;
  };
  return ctx;
}

export type { FakeAudioContext as FakeAudioContextType };
export { FakeGain, FakeOscillator, FakeNode, FakeParam, FakeAnalyser, FakeStereoPanner };
