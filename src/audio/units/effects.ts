import { Unit, type UnitHost } from "../unit";

/* ───────────────────────── Filter ───────────────────────── */

/** Low-pass filter with a slow LFO sweep on cutoff. */
export class FilterUnit extends Unit {
  private readonly filter: BiquadFilterNode;
  private readonly lfo: OscillatorNode;
  private readonly depth: GainNode;

  constructor(host: UnitHost, id: string, params: ConstructorParameters<typeof Unit>[2]) {
    super(host, id, params);
    const ctx = host.audio;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.07;
    this.depth = ctx.createGain();
    this.lfo.connect(this.depth);
    this.depth.connect(this.filter.detune);
    this.lfo.start();
    this.input = this.filter;
    this.output = this.filter;
    this.onParams();
  }

  protected override onParams(): void {
    const now = this.host.audio.currentTime;
    this.filter.frequency.setTargetAtTime(this.num("cutoff"), now, 0.05);
    this.filter.Q.setTargetAtTime(this.num("q"), now, 0.05);
    this.depth.gain.setTargetAtTime(this.num("move") * 1500, now, 0.1);
  }

  override dispose(): void {
    try {
      this.lfo.stop();
    } catch {
      /* already stopped */
    }
    this.filter.disconnect();
  }
}

/* ───────────────────────── Delay ───────────────────────── */

/** Stereo ping-pong style echo with damping and feedback. */
export class DelayUnit extends Unit {
  private readonly inlet: GainNode;
  private readonly outlet: GainNode;
  private readonly wet: GainNode;
  private readonly delays: DelayNode[] = [];
  private readonly feedbacks: GainNode[] = [];

  constructor(host: UnitHost, id: string, params: ConstructorParameters<typeof Unit>[2]) {
    super(host, id, params);
    const ctx = host.audio;
    this.inlet = ctx.createGain();
    this.outlet = ctx.createGain();
    this.wet = ctx.createGain();
    const dry = ctx.createGain();
    this.inlet.connect(dry);
    dry.connect(this.outlet);
    this.wet.connect(this.outlet);

    for (const pan of [-0.8, 0.8]) {
      const delay = ctx.createDelay(3);
      const damp = ctx.createBiquadFilter();
      damp.type = "lowpass";
      damp.frequency.value = 2200;
      const feedback = ctx.createGain();
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      this.inlet.connect(delay);
      delay.connect(damp);
      damp.connect(feedback);
      feedback.connect(delay);
      delay.connect(panner);
      panner.connect(this.wet);
      this.delays.push(delay);
      this.feedbacks.push(feedback);
    }

    this.input = this.inlet;
    this.output = this.outlet;
    this.onParams();
  }

  protected override onParams(): void {
    const now = this.host.audio.currentTime;
    const time = this.num("time");
    this.delays[0].delayTime.setTargetAtTime(time, now, 0.15);
    this.delays[1].delayTime.setTargetAtTime(time * 0.75, now, 0.15);
    for (const feedback of this.feedbacks) {
      feedback.gain.setTargetAtTime(this.num("feedback"), now, 0.05);
    }
    this.wet.gain.setTargetAtTime(this.num("mix"), now, 0.05);
  }

  override dispose(): void {
    this.inlet.disconnect();
    this.outlet.disconnect();
  }
}

/* ───────────────────────── Reverb ───────────────────────── */

/** Procedural impulse response: exponential decay with progressive damping. */
export function buildImpulseResponse(
  ctx: BaseAudioContext,
  seconds: number,
  damping: number,
  random: () => number = Math.random,
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const buffer = ctx.createBuffer(2, length, rate);
  const decay = Math.exp(-6.9 / length);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let envelope = 1;
    let lowpass = 0;
    let coefficient = 1;
    for (let i = 0; i < length; i++) {
      if ((i & 63) === 0) {
        const progress = i / length;
        coefficient = Math.max(0.035, 1 - damping * 0.97 * Math.sqrt(Math.min(1, progress * 1.6)));
      }
      lowpass += coefficient * (random() * 2 - 1 - lowpass);
      data[i] = lowpass * envelope * Math.min(1, i / rate / 0.05);
      envelope *= decay;
    }
  }
  return buffer;
}

/** Convolution reverb with regenerated IR (debounced). */
export class ReverbUnit extends Unit {
  private readonly inlet: GainNode;
  private readonly outlet: GainNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly convolver: ConvolverNode;
  private irKey = "";
  private timer: number | undefined;

  constructor(host: UnitHost, id: string, params: ConstructorParameters<typeof Unit>[2]) {
    super(host, id, params);
    const ctx = host.audio;
    this.inlet = ctx.createGain();
    this.outlet = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.convolver = ctx.createConvolver();
    const preDelay = ctx.createDelay(0.5);
    preDelay.delayTime.value = 0.035;
    this.inlet.connect(this.dry);
    this.dry.connect(this.outlet);
    this.inlet.connect(preDelay);
    preDelay.connect(this.convolver);
    this.convolver.connect(this.wet);
    this.wet.connect(this.outlet);
    this.input = this.inlet;
    this.output = this.outlet;
    this.onParams();
  }

  protected override onParams(): void {
    const ctx = this.host.audio;
    const now = ctx.currentTime;
    const mix = this.num("mix");
    this.dry.gain.setTargetAtTime(Math.cos((mix * Math.PI) / 2), now, 0.05);
    this.wet.gain.setTargetAtTime(Math.sin((mix * Math.PI) / 2) * 1.2, now, 0.05);

    const key = `${this.num("decay")}|${this.num("damp")}`;
    if (key === this.irKey) return;
    this.irKey = key;
    const rebuild = () => {
      this.convolver.buffer = buildImpulseResponse(ctx, this.num("decay"), this.num("damp"));
    };
    window.clearTimeout(this.timer);
    if (!this.convolver.buffer) rebuild();
    else this.timer = window.setTimeout(rebuild, 350);
  }

  override dispose(): void {
    window.clearTimeout(this.timer);
    this.inlet.disconnect();
    this.outlet.disconnect();
  }
}
