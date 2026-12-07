import { TEMPERAMENTS, frequencyIn, temperamentById } from "../../core/temperament";
import { globalRng, type Rng } from "../../core/random";
import type { Params } from "../../graph/specTypes";
import type { NoteReceiver } from "../types";
import { Unit, type UnitHost } from "../unit";

/**
 * Pipe-organ voice, built the way an organ is built: **one rank = one rank of
 * pipes**, not one oscillator carrying a stacked spectrum.
 *
 * `HARMONICS[i]` is the harmonic number a drawbar at 16′..1′ contributes, so a
 * drawbar set to 8 levels at 8′ adds a full-amplitude pipe, exactly as the
 * physical slider does.
 */
export const HARMONICS = [1, 3, 2, 4, 6, 8, 10, 12, 16] as const;

/** Drawbar levels, 0..8, as printed on the stop. */
export const MAX_DRAWBAR = 8;

/**
 * Weight of a drawbar at level `n`.
 *
 * Drawbars are not linear: position 8 is full and position 1 is a whisper. A
 * `n / 8` mapping makes the lower half of every slider indistinguishable, which
 * is why real instruments are voiced on a curve. This is the classic ~3 dB per
 * step curve, normalised so level 8 = 1.
 */
export function drawbarGain(level: number): number {
  const clamped = Math.max(0, Math.min(MAX_DRAWBAR, level));
  if (clamped === 0) return 0;
  return Math.pow(10, ((clamped - MAX_DRAWBAR) * 3) / 20);
}

/**
 * Detune per pipe, in cents, from its rank.
 *
 * Every pipe in a real organ is tuned by hand, and the errors are what make a
 * full organ shimmer instead of sounding like one fat oscillator. The offsets are
 * fixed per rank — deterministic, not random per note, so a chord does not
 * change character between repeats.
 */
export function pipeDetune(rank: number, ensemble: number): number {
  // A gentle fan: upper ranks drift sharp, lower ranks flat, by up to ±2.5 cents
  // at full ensemble. Tuned pipes (ensemble = 0) sit dead on pitch.
  const fan = ((rank - (HARMONICS.length - 1) / 2) / ((HARMONICS.length - 1) / 2)) * 2.5;
  return fan * ensemble;
}

/**
 * Phase offset per pipe, in radians.
 *
 * An `OscillatorNode` has no phase setting, so the offset is folded into the
 * oscillator's wave instead: a one-harmonic `PeriodicWave` with
 * `real = sin(φ)`, `imag = cos(φ)` starts at exactly phase φ. That is the only
 * exact way to do it, and it costs nothing at note time because the waves are
 * built once per rank.
 */
export function pipePhase(rank: number): number {
  return (rank * 2.399963) % (Math.PI * 2); // golden-angle spread, no alignment
}

/** One-harmonic wave whose single partial begins at phase `phi`. */
export function phasedWave(ctx: BaseAudioContext, phi: number): PeriodicWave {
  const real = new Float32Array(2);
  const imag = new Float32Array(2);
  real[1] = Math.sin(phi);
  imag[1] = Math.cos(phi);
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

/** One pipe: oscillator + gain at one harmonic of one register's pitch. */
interface Pipe {
  readonly osc: OscillatorNode;
  readonly gain: GainNode;
  /** Harmonic this pipe is tuned to. */
  readonly harmonic: number;
  /** Drawbar level currently applied, so `onParams` can skip no-op updates. */
  level: number;
}

interface Voice {
  /** The note this voice holds; `null` means the pool slot is free. */
  midi: number | null;
  /** Scheduled start and end, including the release tail. */
  start: number;
  end: number;
  /** Disconnect after the release is effectively silent. */
  parkAt: number;
  connected: boolean;
  /**
   * Pipe registers. `registers[0]` is always the main set at the written pitch.
   * `registers[1]` is the 4′ coupler (+12 semitones), `registers[2]` the 16′ coupler (−12).
   * Coupler ranks are created on first enable; subsequently they are muted when
   * disabled and reused when re-enabled.
   */
  readonly registers: Pipe[][];
  readonly envelope: GainNode;
  readonly panner: StereoPannerNode;
  /**
   * Chiff chain, built with the voice and reused for every note it plays.
   * Creating a noise source and a band-pass per note was one allocation per note —
   * precisely the cost this design exists to remove.
   */
  readonly chiffSource: AudioBufferSourceNode;
  readonly chiffBand: BiquadFilterNode;
  readonly chiffGain: GainNode;
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export interface OrganDeps {
  readonly rng?: Rng;
}

/** Shortest audible pipe start, so a messy schedule can never stall the pool. */
const MIN_RELEASE = 0.05;

/** Limit per-organ polyphony to keep the audio render thread responsive. */
const DEFAULT_POOL = 8;
const MAX_POOL = 24;
const VOICE_FADE_SECONDS = 0.06;
/** Yield between spare-voice allocations so graph updates do not monopolize the UI. */
const VOICE_BUILD_INTERVAL_MS = 8;

/**
 * Prepared voices are reused during note scheduling. Spare capacity grows in
 * separate tasks, but a note can allocate on demand while the pool is warming.
 * Coupler ranks are created only if the user enables them.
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
  /** Swell box: a shared expression gain in front of every rank. */
  private readonly swell: GainNode;
  /**
   * Wind supply: a compressor standing in for shared air pressure.
   *
   * A real organ's wind chest is common to all pipes, so a dense chord makes every
   * pipe a little quieter and darker — it "sags". A compressor models exactly that:
   * the knee sets how soon the sag starts, and the makeup gain keeps a solo note at
   * the same level as a chord.
   */
  private readonly wind: DynamicsCompressorNode;
  private readonly makeup: GainNode;
  private readonly waves: PeriodicWave[];
  private voices: Voice[] = [];
  private poolLimit = DEFAULT_POOL;
  private initialPoolBuilt = false;
  private buildTimer: number | undefined;
  private readonly retiringVoices = new Map<Voice, number>();
  private bars: readonly number[] = [];
  private barsKey = "";
  private temperamentKey = "";
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: OrganDeps = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
    this.ctx = host.audio;
    // Built once for the lifetime of the unit: the pipe count never changes.
    this.waves = HARMONICS.map((_, rank) => phasedWave(this.ctx, pipePhase(rank)));

    this.bus = this.ctx.createGain();
    this.tone = this.ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.Q.value = 0.4;
    this.tremolo = this.ctx.createGain();
    this.tremolo.gain.value = 1;
    this.levelNode = this.ctx.createGain();
    // Chain: pipes → bus → swell → wind → tone → tremulant → level.
    // Swell sits first so it behaves like a box around the pipes, and wind after it
    // so it measures total demand rather than one manual's setting.
    this.swell = this.ctx.createGain();
    this.swell.gain.value = 1;
    this.wind = this.ctx.createDynamicsCompressor();
    this.wind.ratio.value = 6;
    this.wind.attack.value = 0.02;
    this.wind.release.value = 0.25;
    this.makeup = this.ctx.createGain();
    this.makeup.gain.value = 1;

    this.bus.connect(this.swell);
    this.swell.connect(this.wind);
    this.wind.connect(this.makeup);
    this.makeup.connect(this.tone);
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
    this.resizePool(now);
    this.levelNode.gain.setTargetAtTime(this.num("level"), now, 0.05);
    this.tone.frequency.setTargetAtTime(this.num("tone"), now, 0.05);
    // Swell: a shared expression level. `velocity` no longer touches a pipe's
    // amplitude (a pipe has one loudness); it asks for more wind through the box.
    this.swell.gain.setTargetAtTime(Math.max(0.05, this.num("swell")), now, 0.06);

    // Wind: `wind` 0 disables the sag entirely (threshold high, no makeup), higher
    // values bring the knee down so dense chords compress more.
    const wind = clamp01(this.num("wind"));
    // -6 dB at wind = 1 down to 0 dB (i.e. above any level we produce) at wind = 0.
    this.wind.threshold.setTargetAtTime(-6 * wind, now, 0.1);
    // Makeup restores the level lost at the knee, so switching wind on does not
    // change a single note's loudness — only a chord's.
    this.makeup.gain.setTargetAtTime(1 + wind * 0.55, now, 0.1);

    const tremulant = this.num("tremulant");
    this.amDepth.gain.setTargetAtTime(tremulant * 0.3, now, 0.1);
    this.vibratoDepth.gain.setTargetAtTime(tremulant * 10, now, 0.1);

    // A temperament change retunes all registers on sounding voices: switching
    // the tuning while a chord is held must be audible, or the control feels broken.
    const temperamentKey = String(Math.round(this.num("temperament")));
    if (temperamentKey !== this.temperamentKey) {
      this.temperamentKey = temperamentKey;
      for (const voice of this.voices) {
        if (voice.midi === null) continue;
        for (let regIndex = 0; regIndex < voice.registers.length; regIndex += 1) {
          const transpose = regIndex === 0 ? 0 : regIndex === 1 ? 12 : -12;
          for (const pipe of voice.registers[regIndex]) {
            pipe.osc.frequency.setTargetAtTime(
              this.pipeFrequency(voice.midi, pipe.harmonic, transpose),
              now,
              0.02,
            );
          }
        }
      }
    }

    const raw = this.params.bars;
    const bars = Array.isArray(raw) ? raw : [];
    const barsKey = bars.join(",");
    if (barsKey !== this.barsKey) {
      this.barsKey = barsKey;
      this.bars = bars;
      // Drawbar changes are retuned live on sounding pipes: pulling a stop while a
      // chord is held must be audible, as it is on a real organ.
      for (const voice of this.voices) this.applyBars(voice, now);
    }

    // Kopula on/off: activate or mute the coupler registers on sounding voices.
    this.applyCouplers(now);
  }

  /** Activate or mute the 4′ / 16′ kopula registers on every sounding voice. */
  private applyCouplers(now: number): void {
    const coupler4On = this.num("coupler4") > 0.5;
    const coupler16On = this.num("coupler16") > 0.5;
    for (const voice of this.voices) {
      for (const [index, enabled] of [
        [1, coupler4On],
        [2, coupler16On],
      ] as const) {
        if (enabled && voice.registers[index].length === 0) {
          voice.registers[index] = this.buildRegister();
          this.connectRegister(voice.registers[index], voice.envelope, true);
        }
      }
      if (voice.midi === null) continue;
      // Register 1 = 4′ kopula (+12 semitones), register 2 = 16′ kopula (−12).
      this.setRegisterGain(voice.registers[1], voice.midi, coupler4On ? 12 : null, now);
      this.setRegisterGain(voice.registers[2], voice.midi, coupler16On ? -12 : null, now);
    }
  }

  /** Set one register's gains to the drawbar curve when active, to 0 when muted. */
  private setRegisterGain(
    register: Pipe[],
    midi: number | null,
    transpose: number | null,
    now: number,
  ): void {
    const active = transpose !== null && midi !== null;
    const ensemble = this.num("ensemble");
    register.forEach((pipe, rank) => {
      const level = active ? (this.bars[rank] ?? 0) : 0;
      if (level === pipe.level && !active) return;
      pipe.level = level;
      pipe.gain.gain.setTargetAtTime(drawbarGain(level) * 0.13, now, 0.03);
      if (active) {
        pipe.osc.frequency.setTargetAtTime(
          this.pipeFrequency(midi, pipe.harmonic, transpose),
          now,
          0.02,
        );
        pipe.osc.detune.setTargetAtTime(pipeDetune(rank, ensemble), now, 0.05);
      }
    });
  }

  /** Push the current drawbar set onto one voice's ranks, across all active registers. */
  private applyBars(voice: Voice, now: number): void {
    const ensemble = this.num("ensemble");
    for (let regIndex = 0; regIndex < voice.registers.length; regIndex += 1) {
      const transpose = regIndex === 0 ? 0 : regIndex === 1 ? 12 : -12;
      const active = transpose === 0 || this.num(regIndex === 1 ? "coupler4" : "coupler16") > 0.5;
      voice.registers[regIndex].forEach((pipe, rank) => {
        const level = active ? (this.bars[rank] ?? 0) : 0;
        if (level === pipe.level && !active) return;
        pipe.level = level;
        pipe.gain.gain.setTargetAtTime(drawbarGain(level) * 0.13, now, 0.03);
        if (active) {
          pipe.osc.detune.setTargetAtTime(pipeDetune(rank, ensemble), now, 0.05);
        }
      });
    }
  }

  /** The temperament currently selected by the `temperament` choice param. */
  private get temperament() {
    const index = Math.round(this.num("temperament"));
    return temperamentById(TEMPERAMENTS[index]?.id ?? "equal");
  }

  /**
   * Frequency of one pipe.
   *
   * The 8′ rank sounds an octave below the written note, so the temperament is
   * applied to the note first and the footage factor after — tuning is a property
   * of the pipe's pitch, not of the rank. `transpose` shifts the written note by
   * semitones: +12 for the 4′ coupler, −12 for the 16′ coupler.
   */
  private pipeFrequency(midi: number, harmonic: number, transpose: number = 0): number {
    return (frequencyIn(midi + transpose, this.temperament) / 2) * harmonic;
  }

  /** Build one register: one pipe per drawbar rank, all always present. Pipes are not yet connected to an envelope. */
  private buildRegister(): Pipe[] {
    return HARMONICS.map((harmonic, rank) => {
      const osc = this.ctx.createOscillator();
      // Each rank starts at its own phase, so the attack does not sum into a click
      // and the ranks do not line up into one fat oscillator.
      osc.setPeriodicWave(this.waves[rank] ?? phasedWave(this.ctx, pipePhase(rank)));
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      osc.frequency.value = 220;
      osc.detune.value = pipeDetune(rank, this.num("ensemble"));
      this.vibratoDepth.connect(osc.detune);
      osc.start();
      return { osc, gain, harmonic, level: 0 };
    });
  }

  /** Connect one register's pipes to the voice envelope, muted if `silent`. */
  private connectRegister(register: Pipe[], envelope: GainNode, silent: boolean): void {
    for (const pipe of register) {
      pipe.gain.connect(envelope);
      if (silent) pipe.gain.gain.value = 0;
    }
  }

  /** Build a voice: three registers (main, 4′ coupler, 16′ coupler), sharing one envelope, pan and chiff. */
  private createVoice(): Voice {
    const ctx = this.ctx;
    const envelope = ctx.createGain();
    // Silent until a note claims it, so a parked voice costs nothing.
    envelope.gain.value = 0;
    const panner = ctx.createStereoPanner();
    envelope.connect(panner);

    const registers: Pipe[][] = [this.buildRegister(), [], []];
    this.connectRegister(registers[0], envelope, false); // main: sounds
    this.connectRegister(registers[1], envelope, true); // 4′ coupler: muted until kopula on
    this.connectRegister(registers[2], envelope, true); // 16′ coupler: muted until kopula on

    const chiffSource = ctx.createBufferSource();
    chiffSource.buffer = this.host.noise;
    chiffSource.loop = true;
    const chiffBand = ctx.createBiquadFilter();
    chiffBand.type = "bandpass";
    chiffBand.Q.value = 1.2;
    const chiffGain = ctx.createGain();
    chiffGain.gain.value = 0;
    chiffSource.connect(chiffBand);
    chiffBand.connect(chiffGain);
    chiffGain.connect(panner);
    chiffSource.start();

    return {
      midi: null,
      start: 0,
      end: 0,
      parkAt: 0,
      connected: false,
      registers,
      envelope,
      panner,
      chiffSource,
      chiffBand,
      chiffGain,
    };
  }

  /** Prepare enabled couplers on a new voice without revisiting other voices. */
  private createPreparedVoice(): Voice {
    const voice = this.createVoice();
    for (const [index, key] of [
      [1, "coupler4"],
      [2, "coupler16"],
    ] as const) {
      if (this.num(key) > 0.5) {
        voice.registers[index] = this.buildRegister();
        this.connectRegister(voice.registers[index], voice.envelope, true);
      }
    }
    return voice;
  }

  private schedulePoolGrowth(): void {
    if (this.buildTimer !== undefined || this.voices.length >= this.poolLimit) return;
    this.buildTimer = window.setTimeout(() => {
      this.buildTimer = undefined;
      if (this.voices.length < this.poolLimit) this.voices.push(this.createPreparedVoice());
      this.schedulePoolGrowth();
    }, VOICE_BUILD_INTERVAL_MS);
  }

  /** Resize the cap immediately, building extra spare voices in separate tasks. */
  private resizePool(now: number): void {
    const raw = this.params.polyphony;
    const limit =
      typeof raw === "number" && Number.isFinite(raw)
        ? Math.max(1, Math.min(MAX_POOL, Math.round(raw)))
        : DEFAULT_POOL;
    this.poolLimit = limit;
    if (!this.initialPoolBuilt) {
      // Preserve the normal eight-voice startup pool. Larger limits warm up in
      // the background, while notes can claim a new voice on demand.
      while (this.voices.length < Math.min(limit, DEFAULT_POOL))
        this.voices.push(this.createVoice());
      this.initialPoolBuilt = true;
    }
    if (this.buildTimer !== undefined && this.voices.length >= limit) {
      window.clearTimeout(this.buildTimer);
      this.buildTimer = undefined;
    }
    while (this.voices.length > limit) {
      const idle = this.voices.findIndex((voice) => voice.midi === null || voice.end <= now);
      const index = idle >= 0 ? idle : this.voices.length - 1;
      const [voice] = this.voices.splice(index, 1);
      for (const param of [voice.envelope.gain, voice.chiffGain.gain]) {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(0, now + VOICE_FADE_SECONDS);
      }
      const timer = window.setTimeout(
        () => {
          this.retiringVoices.delete(voice);
          this.disposeVoice(voice);
        },
        VOICE_FADE_SECONDS * 1000 + 30,
      );
      this.retiringVoices.set(voice, timer);
    }
    this.schedulePoolGrowth();
  }

  private findVoice(midi: number, now: number): Voice {
    // Reuse the voice already holding this pitch: a re-triggered note must not
    // stack a second pipe rank on top of the first.
    const same = this.voices.find((voice) => voice.midi === midi);
    if (same) return same;
    const free = this.voices.find((voice) => voice.midi === null || voice.end <= now);
    if (free) return free;
    // Never discard polyphony just because background warming has not finished.
    if (this.voices.length < this.poolLimit) {
      const voice = this.createPreparedVoice();
      this.voices.push(voice);
      return voice;
    }
    // Steal the voice that will have finished soonest.
    return this.voices.reduce((oldest, voice) => (voice.end < oldest.end ? voice : oldest));
  }

  noteOn(midi: number, time: number, duration: number, velocity: number): void {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const requestedStart = Math.max(time, now);
    const voice = this.findVoice(midi, now);
    const busy = voice.midi !== null && voice.end > requestedStart;
    const fadeSeconds = 0.025;
    const fadeStart = Math.max(now, requestedStart - fadeSeconds);
    const start = busy ? Math.max(requestedStart, fadeStart + fadeSeconds) : requestedStart;
    const attack = this.num("attack") * this.rng.range(0.85, 1.15);
    const release = Math.max(MIN_RELEASE, this.num("release"));
    const end = start + Math.max(0.1, duration);
    const peak = 0.62 * (0.55 + 0.45 * velocity);

    if (busy) {
      // Hold the current automation and fade BEFORE retuning. With one voice,
      // consecutive notes otherwise cut the waveform at a non-zero crossing.
      for (const gain of [voice.envelope.gain, voice.chiffGain.gain]) {
        if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(fadeStart);
        else {
          const value = gain.value;
          gain.cancelScheduledValues(fadeStart);
          gain.setValueAtTime(value, fadeStart);
        }
        // Finish just before the new attack so its automation cannot cancel the fade.
        gain.linearRampToValueAtTime(0, start - 0.001);
      }
    }
    if (!voice.connected) {
      voice.panner.connect(this.bus);
      voice.connected = true;
    }
    voice.midi = midi;
    voice.start = start;
    voice.end = end + release;
    // Release uses a release/4 time constant. Wait eight time constants and
    // allow chiff to finish before detaching, so parking cannot cut a tail.
    voice.parkAt = Math.max(end + release * 2, start + 0.25);
    voice.panner.pan.setValueAtTime(this.rng.range(-0.4, 0.4), start);
    const ensemble = this.num("ensemble");
    const coupler4On = this.num("coupler4") > 0.5;
    const coupler16On = this.num("coupler16") > 0.5;
    for (let regIndex = 0; regIndex < voice.registers.length; regIndex += 1) {
      const transpose = regIndex === 0 ? 0 : regIndex === 1 ? 12 : -12;
      const active = regIndex === 0 || (regIndex === 1 ? coupler4On : coupler16On);
      voice.registers[regIndex].forEach((pipe, rank) => {
        if (active) {
          pipe.osc.frequency.setValueAtTime(
            this.pipeFrequency(midi + transpose, pipe.harmonic),
            start,
          );
          pipe.osc.detune.setValueAtTime(pipeDetune(rank, ensemble), start);
          pipe.gain.gain.cancelScheduledValues(start);
          pipe.gain.gain.setValueAtTime(drawbarGain(this.bars[rank] ?? 0) * 0.13, start);
        } else {
          pipe.gain.gain.cancelScheduledValues(start);
          pipe.gain.gain.setValueAtTime(0, start);
        }
      });
    }
    this.applyBars(voice, start);

    // Start from *silence*, not from `.value`: the fake (and a suspended
    // context) reports 0 here, and scheduling that 0 at `start` would overwrite
    // the peak and swallow the attack. A stolen voice is already faded out above.
    voice.envelope.gain.cancelScheduledValues(start);
    voice.envelope.gain.setValueAtTime(0, start);
    voice.envelope.gain.setTargetAtTime(peak, start, Math.max(0.005, attack / 3));
    voice.envelope.gain.setTargetAtTime(0, end, release / 4);

    const chiff = this.num("chiff");
    if (chiff > 0.02) this.playChiff(voice, start, this.pipeFrequency(midi, 8), chiff * velocity);
    else this.silenceChiff(voice, start);
    this.host.pulse(this.id, start, end + release * 0.4);
  }

  /** Mute the chiff chain, so a reused voice cannot inherit the previous note's. */
  private silenceChiff(voice: Voice, start: number): void {
    voice.chiffGain.gain.cancelScheduledValues(start);
    voice.chiffGain.gain.setValueAtTime(0, start);
  }

  /**
   * Chiff: a short band-passed noise burst at the pipe's lip.
   *
   * The chain already exists on the voice, so this only automates gains. The
   * noise offset picks a fresh slice of the loop so repeated notes do not sound
   * identical.
   */
  private playChiff(voice: Voice, start: number, frequency: number, amount: number): void {
    voice.chiffBand.frequency.setValueAtTime(Math.min(frequency * 2, 9000), start);
    const gain = voice.chiffGain.gain;
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(amount * 0.12, start + 0.012);
    gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
  }

  /** Swell (expression) gain node, for tests and diagnostics. */
  get swellGain(): GainNode {
    return this.swell;
  }

  /** Wind compressor, for tests and diagnostics. */
  get windNode(): DynamicsCompressorNode {
    return this.wind;
  }

  /** Id of the temperament in use, for tests and telemetry. */
  get tuning(): string {
    return this.temperament.id;
  }

  /** Number of pipes per register (one per drawbar rank), for tests and telemetry. */
  get ranks(): number {
    return this.voices[0]?.registers[0]?.length ?? HARMONICS.length;
  }

  /** Voices currently holding or releasing a note. */
  get sounding(): number {
    return this.voices.filter((voice) => voice.midi !== null).length;
  }

  /** Envelope of the voice holding `midi`, for tests and diagnostics. */
  envelopeFor(midi: number): GainNode | null {
    return this.voices.find((voice) => voice.midi === midi)?.envelope ?? null;
  }

  /** Chiff chain gain for the voice holding `midi`, for tests and diagnostics. */
  chiffGainFor(midi: number): GainNode | null {
    return this.voices.find((voice) => voice.midi === midi)?.chiffGain ?? null;
  }

  /** Pipe frequencies of the voice holding `midi`, main register, in drawbar order. */
  pipeFrequenciesFor(midi: number): readonly (number | null)[] {
    const voice = this.voices.find((candidate) => candidate.midi === midi);
    return (voice?.registers[0] ?? []).map((pipe) => pipe.osc.frequency.value ?? null);
  }

  /** Gain nodes of the ranks, main register, in drawbar order, for the voice holding `midi`. */
  pipeGainsFor(midi: number): readonly GainNode[] {
    return (this.voices.find((voice) => voice.midi === midi)?.registers[0] ?? []).map(
      (p) => p.gain,
    );
  }

  /** Detach silent slots from the render graph; their prebuilt pipes are reused. */
  parkIdleVoices(now: number): void {
    for (const voice of this.voices) {
      if (voice.connected && now >= voice.parkAt) {
        voice.panner.disconnect(this.bus);
        voice.connected = false;
      }
    }
  }

  /** Approximate voices whose scheduled attack or release is currently audible. */
  activeVoiceCount(now = this.ctx.currentTime): number {
    return this.voices.filter(
      (voice) => voice.midi !== null && voice.start <= now && now < voice.end,
    ).length;
  }

  override customLevel(now = this.ctx.currentTime): number {
    return Math.min(1, this.activeVoiceCount(now) / 4);
  }

  override dispose(): void {
    if (this.buildTimer !== undefined) window.clearTimeout(this.buildTimer);
    this.buildTimer = undefined;
    try {
      this.lfo.stop();
    } catch {
      /* already stopped */
    }
    for (const voice of this.voices) this.disposeVoice(voice);
    for (const [voice, timer] of this.retiringVoices) {
      window.clearTimeout(timer);
      this.disposeVoice(voice);
    }
    this.retiringVoices.clear();
    this.voices = [];
    this.swell.disconnect();
    this.wind.disconnect();
    this.makeup.disconnect();
    this.bus.disconnect();
    this.levelNode.disconnect();
  }
  private disposeVoice(voice: Voice): void {
    for (const register of voice.registers) {
      for (const pipe of register) {
        try {
          this.vibratoDepth.disconnect(pipe.osc.detune);
        } catch {
          /* already disconnected */
        }
        try {
          pipe.osc.stop();
        } catch {
          /* already stopped */
        }
        pipe.osc.disconnect();
        pipe.gain.disconnect();
      }
    }
    try {
      voice.chiffSource.stop();
    } catch {
      /* already stopped */
    }
    voice.chiffSource.disconnect();
    voice.chiffBand.disconnect();
    voice.chiffGain.disconnect();
    voice.envelope.disconnect();
    voice.panner.disconnect();
  }
}
