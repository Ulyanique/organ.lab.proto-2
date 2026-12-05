import { midiToFreq } from "../../core/music";
import { globalRng, type Rng } from "../../core/random";
import type { Params } from "../../graph/specTypes";
import type { NoteReceiver } from "../types";
import { Unit, type UnitHost } from "../unit";

/** Footage → harmonic index relative to 16' (fundamental = f/2). */
const HARMONICS = [1, 3, 2, 4, 6, 8, 10, 12, 16] as const;
const WAVE_SIZE = 17;

export interface OrganDeps {
  readonly rng?: Rng;
}

/**
 * Pipe-organ voice.
 *
 * Renders each note from a drawbar-weighted periodic wave with attack/release,
 * optional duplicated "ensemble" detune, tremulant (AM + vibrato) and chiff
 * (band-passed noise transient).
 */
export class OrganUnit extends Unit implements NoteReceiver {
  private readonly ctx: AudioContext;
  private readonly bus: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly tremolo: GainNode;
  private readonly levelNode: GainNode;
  private readonly lfo: OscillatorNode;
  private readonly amDepth: GainNode;
  private readonly vibratoDepth: GainNode;
  private wave: PeriodicWave | null = null;
  private barsKey = "";
  private activeVoices = 0;
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: OrganDeps = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
    this.ctx = host.audio;

    this.bus = this.ctx.createGain();
    this.tone = this.ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.4;
    this.tremolo = this.ctx.createGain();
    this.tremolo.gain.value = 1;
    this.levelNode = this.ctx.createGain();
    this.bus.connect(this.tone);
    this.tone.connect(this.tremolo);
    this.tremolo.connect(this.levelNode);

    this.lfo = this.ctx.createOscillator();
    this.lfo.frequency.value = 4.7;
    this.amDepth = this.ctx.createGain();
    this.vibratoDepth = this.ctx.createGain();
    this.lfo.connect(this.amDepth);
    this.amDepth.connect(this.tremolo.gain);
    this.lfo.connect(this.vibratoDepth);
    this.lfo.start();

    this.output = this.levelNode;
    this.onParams();
  }

  protected override onParams(): void {
    const now = this.ctx.currentTime;
    this.levelNode.gain.setTargetAtTime(this.num("level"), now, 0.05);
    this.tone.frequency.setTargetAtTime(this.num("tone"), now, 0.05);
    const tremulant = this.num("tremulant");
    this.amDepth.gain.setTargetAtTime(tremulant * 0.3, now, 0.1);
    this.vibratoDepth.gain.setTargetAtTime(tremulant * 10, now, 0.1);

    const bars = this.params.bars;
    const key = Array.isArray(bars) ? bars.join(",") : "";
    if (key !== this.barsKey || !this.wave) {
      this.barsKey = key;
      this.wave = this.buildWave(Array.isArray(bars) ? bars : []);
    }
  }

  private buildWave(bars: readonly number[]): PeriodicWave {
    const real = new Float32Array(WAVE_SIZE);
    const imag = new Float32Array(WAVE_SIZE);
    let voiced = false;
    bars.forEach((level, index) => {
      if (level > 0 && HARMONICS[index] < WAVE_SIZE) {
        imag[HARMONICS[index]] += Math.pow(10, -(8 - level) * 0.15);
        voiced = true;
      }
    });
    if (!voiced) imag[2] = 1;
    return this.ctx.createPeriodicWave(real, imag);
  }

  noteOn(midi: number, time: number, duration: number, velocity: number): void {
    const ctx = this.ctx;
    if (!this.wave) return;
    const start = Math.max(time, ctx.currentTime);
    const frequency = midiToFreq(midi) / 2;
    const attack = this.num("attack") * this.rng.range(0.85, 1.15);
    const release = this.num("release");
    const ensemble = this.num("ensemble");
    const chiff = this.num("chiff");
    const end = start + Math.max(0.1, duration);
    const voices = ensemble > 0.03 ? 2 : 1;
    const peak = 0.16 * velocity * (voices === 2 ? 0.62 : 1);

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.setTargetAtTime(peak, start, attack / 3);
    envelope.gain.setTargetAtTime(0, end, release / 4);
    const panner = ctx.createStereoPanner();
    panner.pan.value = this.rng.range(-0.4, 0.4);
    envelope.connect(panner);
    panner.connect(this.bus);

    const stopAt = end + release * 1.6 + 0.2;
    this.activeVoices += voices;
    let released = 0;
    const releaseVoice = () => {
      released += 1;
      if (released === voices) {
        this.activeVoices = Math.max(0, this.activeVoices - voices);
        envelope.disconnect();
        panner.disconnect();
      }
    };

    for (let i = 0; i < voices; i++) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(this.wave);
      osc.frequency.value = frequency;
      const spread = voices === 2 ? (i === 0 ? -1 : 1) * ensemble * 8 : 0;
      osc.detune.value = this.rng.range(-3, 3) + spread;
      this.vibratoDepth.connect(osc.detune);
      osc.connect(envelope);
      osc.start(start);
      osc.stop(stopAt);
      osc.onended = () => {
        try {
          this.vibratoDepth.disconnect(osc.detune);
          osc.disconnect();
        } catch {
          /* already disconnected */
        }
        releaseVoice();
      };
    }

    if (chiff > 0.02) this.playChiff(start, frequency, chiff * velocity, panner);
    this.host.pulse(this.id, start, end + release * 0.4);
  }

  private playChiff(
    start: number,
    frequency: number,
    amount: number,
    destination: AudioNode,
  ): void {
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.host.noise;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = Math.min(frequency * 8, 9000);
    band.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(amount * 0.12, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
    source.connect(band);
    band.connect(gain);
    gain.connect(destination);
    source.start(start, this.rng.range(0, 1.5), 0.25);
    source.onended = () => {
      try {
        source.disconnect();
        band.disconnect();
        gain.disconnect();
      } catch {
        /* already disconnected */
      }
    };
  }

  override customLevel(): number {
    return Math.min(1, this.activeVoices / 4);
  }

  override dispose(): void {
    try {
      this.lfo.stop();
    } catch {
      /* already stopped */
    }
    this.bus.disconnect();
    this.levelNode.disconnect();
  }
}
