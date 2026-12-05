import { Unit } from "./unit";
import type { Engine } from "./engine";
import type { Params } from "../graph/spec";
import { midiToFreq, rand, type NoteSink } from "./music";

/** Футажи → номера гармоник относительно 16' (основной тон волны = f/2) */
const HARMONICS = [1, 3, 2, 4, 6, 8, 10, 12, 16];

/* ───────────── Орган ───────────── */

export class OrganUnit extends Unit implements NoteSink {
  private ctx: AudioContext;
  private bus: GainNode;
  private tone: BiquadFilterNode;
  private trem: GainNode;
  private levelNode: GainNode;
  private lfo: OscillatorNode;
  private amDepth: GainNode;
  private vibDepth: GainNode;
  private wave: PeriodicWave | null = null;
  private barsKey = "";

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    const ctx = engine.ac();
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.4;
    this.trem = ctx.createGain();
    this.trem.gain.value = 1;
    this.levelNode = ctx.createGain();
    this.bus.connect(this.tone);
    this.tone.connect(this.trem);
    this.trem.connect(this.levelNode);
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 4.7;
    this.amDepth = ctx.createGain();
    this.vibDepth = ctx.createGain();
    this.lfo.connect(this.amDepth);
    this.amDepth.connect(this.trem.gain);
    this.lfo.connect(this.vibDepth);
    this.lfo.start();
    this.output = this.levelNode;
    this.onParams();
  }

  protected onParams() {
    const t = this.ctx.currentTime;
    this.levelNode.gain.setTargetAtTime(this.num("level"), t, 0.05);
    this.tone.frequency.setTargetAtTime(this.num("tone"), t, 0.05);
    const trem = this.num("tremulant");
    this.amDepth.gain.setTargetAtTime(trem * 0.3, t, 0.1);
    this.vibDepth.gain.setTargetAtTime(trem * 10, t, 0.1);
    const bars = this.params.bars as number[];
    const key = bars.join(",");
    if (key !== this.barsKey || !this.wave) {
      this.barsKey = key;
      this.wave = this.buildWave(bars);
    }
  }

  private buildWave(bars: number[]): PeriodicWave {
    const real = new Float32Array(17);
    const imag = new Float32Array(17);
    let any = false;
    bars.forEach((v, i) => {
      if (v > 0) {
        imag[HARMONICS[i]] += Math.pow(10, -(8 - v) * 0.15);
        any = true;
      }
    });
    if (!any) imag[2] = 1;
    return this.ctx.createPeriodicWave(real, imag);
  }

  noteOn(midi: number, time: number, dur: number, vel: number) {
    const ctx = this.ctx;
    if (!this.wave) return;
    const start = Math.max(time, ctx.currentTime);
    const f = midiToFreq(midi) / 2;
    const attack = this.num("attack") * rand(0.85, 1.15);
    const release = this.num("release");
    const ens = this.num("ensemble");
    const chiff = this.num("chiff");
    const end = start + Math.max(0.1, dur);
    const count = ens > 0.03 ? 2 : 1;
    const peak = 0.16 * vel * (count === 2 ? 0.62 : 1);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.setTargetAtTime(peak, start, attack / 3);
    env.gain.setTargetAtTime(0, end, release / 4);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rand(-0.4, 0.4);
    env.connect(pan);
    pan.connect(this.bus);

    const stopAt = end + release * 1.6 + 0.2;
    for (let i = 0; i < count; i++) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.wave);
      o.frequency.value = f;
      const spread = count === 2 ? (i === 0 ? -1 : 1) * ens * 8 : 0;
      o.detune.value = rand(-3, 3) + spread;
      this.vibDepth.connect(o.detune);
      o.connect(env);
      o.start(start);
      o.stop(stopAt);
      o.onended = () => {
        try {
          this.vibDepth.disconnect(o.detune);
          o.disconnect();
          if (i === 0) {
            env.disconnect();
            pan.disconnect();
          }
        } catch {
          /* уже отключено */
        }
      };
    }

    if (chiff > 0.02) {
      const src = ctx.createBufferSource();
      src.buffer = this.engine.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = Math.min(f * 8, 9000);
      bp.Q.value = 1.2;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0, start);
      cg.gain.linearRampToValueAtTime(chiff * 0.12 * vel, start + 0.012);
      cg.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      src.connect(bp);
      bp.connect(cg);
      cg.connect(pan);
      src.start(start, rand(0, 1.5), 0.25);
      src.onended = () => {
        try {
          src.disconnect();
          bp.disconnect();
          cg.disconnect();
        } catch {
          /* уже отключено */
        }
      };
    }

    this.engine.pulse(this.id, start, end + release * 0.4);
  }

  dispose() {
    try {
      this.lfo.stop();
    } catch {
      /* ignore */
    }
    this.bus.disconnect();
    this.levelNode.disconnect();
  }
}

/* ───────────── Фильтр ───────────── */

export class FilterUnit extends Unit {
  private f: BiquadFilterNode;
  private lfo: OscillatorNode;
  private depth: GainNode;

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    const ctx = engine.ac();
    this.f = ctx.createBiquadFilter();
    this.f.type = "lowpass";
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.07;
    this.depth = ctx.createGain();
    this.lfo.connect(this.depth);
    this.depth.connect(this.f.detune);
    this.lfo.start();
    this.input = this.f;
    this.output = this.f;
    this.onParams();
  }

  protected onParams() {
    const t = this.engine.ac().currentTime;
    this.f.frequency.setTargetAtTime(this.num("cutoff"), t, 0.05);
    this.f.Q.setTargetAtTime(this.num("q"), t, 0.05);
    this.depth.gain.setTargetAtTime(this.num("move") * 1500, t, 0.1);
  }

  dispose() {
    try {
      this.lfo.stop();
    } catch {
      /* ignore */
    }
    this.f.disconnect();
  }
}

/* ───────────── Эхо ───────────── */

export class DelayUnit extends Unit {
  private inp: GainNode;
  private out: GainNode;
  private wet: GainNode;
  private delays: DelayNode[] = [];
  private fbs: GainNode[] = [];

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    const ctx = engine.ac();
    this.inp = ctx.createGain();
    this.out = ctx.createGain();
    this.wet = ctx.createGain();
    const dry = ctx.createGain();
    this.inp.connect(dry);
    dry.connect(this.out);
    this.wet.connect(this.out);
    [-0.8, 0.8].forEach((p) => {
      const d = ctx.createDelay(3);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2200;
      const fb = ctx.createGain();
      const pan = ctx.createStereoPanner();
      pan.pan.value = p;
      this.inp.connect(d);
      d.connect(lp);
      lp.connect(fb);
      fb.connect(d);
      d.connect(pan);
      pan.connect(this.wet);
      this.delays.push(d);
      this.fbs.push(fb);
    });
    this.input = this.inp;
    this.output = this.out;
    this.onParams();
  }

  protected onParams() {
    const t = this.engine.ac().currentTime;
    const time = this.num("time");
    this.delays[0].delayTime.setTargetAtTime(time, t, 0.15);
    this.delays[1].delayTime.setTargetAtTime(time * 0.75, t, 0.15);
    this.fbs.forEach((fb) => fb.gain.setTargetAtTime(this.num("feedback"), t, 0.05));
    this.wet.gain.setTargetAtTime(this.num("mix"), t, 0.05);
  }

  dispose() {
    this.inp.disconnect();
    this.out.disconnect();
  }
}

/* ───────────── Реверб ───────────── */

function makeIR(ctx: AudioContext, seconds: number, damp: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.floor(rate * seconds);
  const buf = ctx.createBuffer(2, len, rate);
  const k = Math.exp(-6.9 / len);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let env = 1;
    let lp = 0;
    let a = 1;
    for (let i = 0; i < len; i++) {
      if ((i & 63) === 0) {
        const x = i / len;
        a = Math.max(0.035, 1 - damp * 0.97 * Math.sqrt(Math.min(1, x * 1.6)));
      }
      lp += a * (Math.random() * 2 - 1 - lp);
      d[i] = lp * env * Math.min(1, i / rate / 0.05);
      env *= k;
    }
  }
  return buf;
}

export class ReverbUnit extends Unit {
  private inp: GainNode;
  private out: GainNode;
  private dry: GainNode;
  private wet: GainNode;
  private conv: ConvolverNode;
  private irKey = "";
  private timer: number | undefined;

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    const ctx = engine.ac();
    this.inp = ctx.createGain();
    this.out = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.conv = ctx.createConvolver();
    const pre = ctx.createDelay(0.5);
    pre.delayTime.value = 0.035;
    this.inp.connect(this.dry);
    this.dry.connect(this.out);
    this.inp.connect(pre);
    pre.connect(this.conv);
    this.conv.connect(this.wet);
    this.wet.connect(this.out);
    this.input = this.inp;
    this.output = this.out;
    this.onParams();
  }

  protected onParams() {
    const ctx = this.engine.ac();
    const t = ctx.currentTime;
    const mix = this.num("mix");
    this.dry.gain.setTargetAtTime(Math.cos((mix * Math.PI) / 2), t, 0.05);
    this.wet.gain.setTargetAtTime(Math.sin((mix * Math.PI) / 2) * 1.2, t, 0.05);
    const key = `${this.num("decay")}|${this.num("damp")}`;
    if (key === this.irKey) return;
    this.irKey = key;
    const build = () => {
      this.conv.buffer = makeIR(ctx, this.num("decay"), this.num("damp"));
    };
    window.clearTimeout(this.timer);
    if (!this.conv.buffer) build();
    else this.timer = window.setTimeout(build, 350);
  }

  dispose() {
    window.clearTimeout(this.timer);
    this.inp.disconnect();
    this.out.disconnect();
  }
}

/* ───────────── Выход ───────────── */

export class OutputUnit extends Unit {
  level: GainNode;
  analyser: AnalyserNode;
  private comp: DynamicsCompressorNode;

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    const ctx = engine.ac();
    this.level = ctx.createGain();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 24;
    this.comp.ratio.value = 3;
    this.comp.attack.value = 0.03;
    this.comp.release.value = 0.35;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.88;
    this.level.connect(this.comp);
    this.level.connect(this.analyser);
    this.comp.connect(engine.master);
    this.input = this.level;
    this.onParams();
  }

  protected onParams() {
    this.level.gain.setTargetAtTime(this.num("level"), this.engine.ac().currentTime, 0.05);
  }

  dispose() {
    this.level.disconnect();
    this.comp.disconnect();
  }
}
