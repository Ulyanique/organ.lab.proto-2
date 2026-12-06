/**
 * The audio engine facade.
 *
 * Responsibilities, in order of priority:
 *  - own the AudioContext lifecycle (start/stop with click-free fades);
 *  - keep the live unit graph in sync with the declarative patch;
 *  - look ahead on a worker-driven clock and let generators schedule notes;
 *  - expose cheap telemetry (per-node activity, analyser, status).
 *
 * Everything heavier than that lives in `reconcile.ts`, `generators/` and
 * `units/`, so this class stays a coordinator rather than a god object.
 */
import { NOTE_NAMES, Transport, defaultCtx, type MusicCtx, type Win } from "../core/music";
import type { Graph, NodeData } from "../graph/types";

import { createTicker, type Ticker } from "./clockWorker";
import {
  SCHEDULER_WINDOW_MS,
  summarizeScheduler,
  type SchedulerSample,
} from "./schedulerTelemetry";
import { reconcile, isContextSource, type Reconciliation } from "./reconcile";
import { GENERATOR_FACTORY } from "./generators";
import { HarmonyUnit } from "./generators/harmony";
import { KeyUnit } from "./generators/key";
import { SOUND_FACTORY } from "./units";
import { OutputUnit } from "./units/output";
import { OrganUnit } from "./units/organ";
import { VisualizerUnit } from "./units/visualizer";
import type { Unit } from "./unit";
import { type UnitHost } from "./unit";
import type { EngineStatus } from "./types";

const LOOKAHEAD_SECONDS = 0.9;
const TICK_MS = 100;
const START_FADE_SECONDS = 2;
const STOP_FADE_TAU = 0.35;
const SUSPEND_DELAY_MS = 2200;
const PULSE_HISTORY_SECONDS = 4;
const MAX_PULSES = 48;
const MAX_LEVEL_DEPTH = 12;

interface Pulse {
  start: number;
  end: number;
}

/** Factory table for every node type, merged once at module load. */
const UNIT_FACTORY = { ...GENERATOR_FACTORY, ...SOUND_FACTORY };

export class Engine implements UnitHost {
  private ctxInternal: AudioContext | null = null;
  private masterInternal: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private graph: Graph = { nodes: [], edges: [] };
  private runtime: Reconciliation = { units: new Map(), audioEdges: new Map(), generators: [] };
  private readonly pulses = new Map<string, Pulse[]>();
  private readonly defaultTransport = new Transport();
  private ticker: Ticker | null = null;
  private stopTimeout: number | undefined;
  private isRunning = false;
  private readonly schedulerDelays: SchedulerSample[] = [];

  /* ── UnitHost ── */

  get audio(): AudioContext {
    if (!this.ctxInternal) throw new Error("AudioContext has not been created yet");
    return this.ctxInternal;
  }

  get master(): GainNode {
    if (!this.masterInternal) throw new Error("Master bus has not been created yet");
    return this.masterInternal;
  }

  get noise(): AudioBuffer {
    if (!this.noiseBuffer) throw new Error("Noise buffer has not been created yet");
    return this.noiseBuffer;
  }

  get running(): boolean {
    return this.isRunning;
  }

  /** Raw context for spectrums/debugging (null before first start). */
  get context(): AudioContext | null {
    return this.ctxInternal;
  }

  /* ── lifecycle ── */

  async start(): Promise<void> {
    window.clearTimeout(this.stopTimeout);
    if (!this.ctxInternal) this.initialise();
    const ctx = this.audio;
    await ctx.resume();
    const now = ctx.currentTime;
    const master = this.master;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(1, now + START_FADE_SECONDS);
    this.isRunning = true;
    this.schedulerDelays.length = 0;
    this.ticker ??= createTicker(TICK_MS, (delay) => {
      if (!this.isRunning) return;
      const time = Date.now();
      this.schedulerDelays.push({ time, delay });
      while (
        this.schedulerDelays.length &&
        this.schedulerDelays[0].time < time - SCHEDULER_WINDOW_MS
      )
        this.schedulerDelays.shift();
      this.tick();
    });
    this.ticker.start();
    this.tick();
  }

  stop(): void {
    if (!this.ctxInternal || !this.isRunning) return;
    this.isRunning = false;
    const now = this.ctxInternal.currentTime;
    const master = this.master;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.setTargetAtTime(0, now, STOP_FADE_TAU);
    this.stopTimeout = window.setTimeout(() => {
      if (this.isRunning || !this.ctxInternal) return;
      this.ticker?.stop();
      void this.ctxInternal.suspend();
    }, SUSPEND_DELAY_MS);
  }

  async toggle(): Promise<boolean> {
    if (this.isRunning) {
      this.stop();
      return false;
    }
    await this.start();
    return true;
  }

  private initialise(): void {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) throw new Error("Web Audio API is not supported in this browser");
    // Use the browser default, matching the independently working output test.
    // This also avoids forcing a high-latency output configuration.
    const ctx = new Ctor();
    this.ctxInternal = ctx;
    const master = ctx.createGain();
    master.gain.value = 0;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    master.connect(analyser);
    analyser.connect(ctx.destination);
    this.masterAnalyser = analyser;
    this.masterInternal = master;
    const length = ctx.sampleRate * 2;
    const noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noise;
    this.applyGraph();
  }

  /* ── patch → runtime ── */

  setGraph(graph: Graph): void {
    this.graph = graph;
    if (this.ctxInternal) this.applyGraph();
  }

  private applyGraph(): void {
    this.runtime = reconcile(this.graph, this.runtime, (node) => this.createUnit(node));
    for (const id of [...this.pulses.keys()]) {
      if (!this.runtime.units.has(id)) this.pulses.delete(id);
    }
  }

  private createUnit(node: NodeData): Unit {
    const Ctor = UNIT_FACTORY[node.type];
    if (!Ctor) throw new Error(`Unknown node type: ${node.type}`);
    return new Ctor(this, node.id, node.params);
  }

  /* ── scheduling ── */

  private tick(): void {
    if (!this.ctxInternal || !this.isRunning) return;
    const now = this.ctxInternal.currentTime;
    for (const unit of this.runtime.units.values()) {
      if (unit instanceof OrganUnit) unit.parkIdleVoices(now);
    }
    const windows = new Map<object, Win | null>();
    for (const generator of this.runtime.generators) {
      const transport = generator.clock?.getTransport() ?? this.defaultTransport;
      if (!windows.has(transport)) windows.set(transport, transport.step(now, LOOKAHEAD_SECONDS));
      const window = windows.get(transport);
      if (!window) continue;
      try {
        generator.run(window);
      } catch (error) {
        console.error("[engine] generator failed", generator.id, error);
      }
    }
  }

  /* ── telemetry ── */

  pulse(nodeId: string, start: number, end: number): void {
    const list = this.pulses.get(nodeId) ?? [];
    list.push({ start, end });
    if (list.length > MAX_PULSES && this.ctxInternal) {
      const horizon = this.ctxInternal.currentTime - PULSE_HISTORY_SECONDS;
      this.pulses.set(
        nodeId,
        list.filter((pulse) => pulse.end > horizon),
      );
    } else {
      this.pulses.set(nodeId, list);
    }
  }

  level(nodeId: string): number {
    if (!this.ctxInternal) return 0;
    return this.levelDeep(nodeId, this.ctxInternal.currentTime, 0);
  }

  private levelDeep(nodeId: string, now: number, depth: number): number {
    const unit = this.runtime.units.get(nodeId);
    if (!unit || depth > MAX_LEVEL_DEPTH) return 0;
    if (unit.customLevel) return unit.customLevel(now);
    let best = 0;
    for (const pulse of this.pulses.get(nodeId) ?? []) {
      if (now < pulse.start) continue;
      const value = now <= pulse.end ? 1 : Math.exp(-(now - pulse.end) * 2.5);
      if (value > best) best = value;
    }
    if (unit.input) {
      for (const cable of this.runtime.audioEdges.values()) {
        if (cable.to === unit) best = Math.max(best, this.levelDeep(cable.from.id, now, depth + 1));
      }
    }
    return best;
  }

  getAnalyser(nodeId?: string): AnalyserNode | null {
    if (nodeId) {
      const unit = this.runtime.units.get(nodeId);
      return unit instanceof OutputUnit || unit instanceof VisualizerUnit ? unit.analyser : null;
    }
    for (const unit of this.runtime.units.values()) {
      if (unit instanceof OutputUnit) return unit.analyser;
    }
    return null;
  }

  /** Instantaneous levels before the output compressor and after the master bus. */
  outputDiagnostics(): {
    state: AudioContextState;
    gain: number;
    input: number;
    output: number;
  } | null {
    if (!this.ctxInternal || !this.masterInternal || !this.masterAnalyser) return null;
    const peak = (analyser: AnalyserNode | null): number => {
      if (!analyser) return 0;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    };
    return {
      state: this.ctxInternal.state,
      gain: this.masterInternal.gain.value,
      input: peak(this.getAnalyser()),
      output: peak(this.masterAnalyser),
    };
  }

  status(): EngineStatus {
    if (!this.ctxInternal) {
      return {
        running: false,
        elapsed: 0,
        key: "—",
        chord: "—",
        voices: 0,
        schedulerDelayMs: null,
        schedulerWarning: false,
      };
    }
    const now = this.ctxInternal.currentTime;
    const units = [...this.runtime.units.values()];
    const harmony = units.find((u): u is HarmonyUnit => u instanceof HarmonyUnit);
    const key = units.find((u): u is KeyUnit => u instanceof KeyUnit);
    const source = harmony ?? key;
    const context: MusicCtx = isContextSource(source) ? source.getContext() : defaultCtx();

    let chord = "—";
    if (harmony) {
      const transport = harmony.clock?.getTransport() ?? this.defaultTransport;
      if (transport.started) chord = context.chordAt(transport.beatAt(now)).name;
    } else if (key) {
      chord = context.chordAt(0).name;
    }

    const scheduler = summarizeScheduler(this.schedulerDelays, Date.now());

    return {
      running: this.isRunning,
      elapsed: now,
      key: `${NOTE_NAMES[context.root]} ${context.modeName.toLowerCase()}`,
      chord,
      voices: this.isRunning
        ? units.reduce(
            (count, unit) => count + (unit instanceof OrganUnit ? unit.activeVoiceCount(now) : 0),
            0,
          )
        : 0,
      schedulerDelayMs: this.isRunning ? scheduler.maxMs : null,
      schedulerWarning: this.isRunning && scheduler.warning,
    };
  }
}

/** Application-wide singleton. Importable from UI components. */
export const engine = new Engine();
