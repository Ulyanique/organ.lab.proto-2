import { SPECS, NOTE_NAMES, type NodeType } from "../graph/spec";
import type { Edge, Graph, NodeData } from "../graph/types";
import { Unit } from "./unit";
import {
  ChoraleUnit,
  ClockUnit,
  Generator,
  HarmonyUnit,
  KeyUnit,
  MelodyUnit,
  PedalUnit,
} from "./generators";
import { DelayUnit, FilterUnit, OrganUnit, OutputUnit, ReverbUnit } from "./units";
import { Transport, defaultCtx, type CtxProvider, type NoteSink, type Win } from "./music";

const AHEAD = 0.9;
const TICK_MS = 100;

interface Pulse {
  s: number;
  e: number;
}

export interface Status {
  running: boolean;
  elapsed: number;
  key: string;
  chord: string;
}

function isCtxProvider(u: Unit | undefined): u is Unit & CtxProvider {
  return !!u && typeof (u as unknown as CtxProvider).getContext === "function";
}

function isSink(u: Unit | undefined): u is Unit & NoteSink {
  return !!u && typeof (u as unknown as NoteSink).noteOn === "function";
}

export class Engine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  noise!: AudioBuffer;
  running = false;

  private graph: Graph = { nodes: [], edges: [] };
  private units = new Map<string, Unit>();
  private audioEdges = new Map<string, { from: Unit; to: Unit }>();
  private defaultTransport = new Transport();
  private genOrder: Generator[] = [];
  private pulses = new Map<string, Pulse[]>();
  private worker: Worker | null = null;
  private interval: number | undefined;
  private stopTimeout: number | undefined;

  ac(): AudioContext {
    if (!this.ctx) throw new Error("AudioContext не создан");
    return this.ctx;
  }

  /* ── жизненный цикл ── */

  async start() {
    window.clearTimeout(this.stopTimeout);
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: "playback" });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.reconcile();
    }
    await this.ctx.resume();
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(1, t + 2);
    this.running = true;
    this.startTimer();
    this.tick();
  }

  stop() {
    if (!this.ctx || !this.running) return;
    this.running = false;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.setTargetAtTime(0, t, 0.35);
    this.stopTimeout = window.setTimeout(() => {
      if (!this.running && this.ctx) {
        this.ctx.suspend();
        this.stopTimer();
      }
    }, 2200);
  }

  private startTimer() {
    if (this.worker || this.interval !== undefined) return;
    try {
      const blob = new Blob(
        ["let id=0;onmessage=e=>{clearInterval(id);if(e.data==='start'){id=setInterval(()=>postMessage(0)," + TICK_MS + ")}}"],
        { type: "text/javascript" },
      );
      const w = new Worker(URL.createObjectURL(blob));
      w.onmessage = () => this.tick();
      w.postMessage("start");
      this.worker = w;
    } catch {
      this.interval = window.setInterval(() => this.tick(), TICK_MS);
    }
  }

  private stopTimer() {
    if (this.worker) {
      this.worker.postMessage("stop");
      this.worker.terminate();
      this.worker = null;
    }
    if (this.interval !== undefined) {
      window.clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  /* ── планировщик ── */

  private tick() {
    if (!this.ctx || !this.running) return;
    const now = this.ctx.currentTime;
    const wins = new Map<Transport, Win | null>();
    for (const g of this.genOrder) {
      const tr = g.clock ? g.clock.transport : this.defaultTransport;
      if (!wins.has(tr)) wins.set(tr, tr.step(now, AHEAD));
      const w = wins.get(tr);
      if (!w) continue;
      try {
        g.run(w);
      } catch (err) {
        console.error(err);
      }
    }
  }

  /* ── граф ── */

  setGraph(graph: Graph) {
    this.graph = graph;
    if (this.ctx) this.reconcile();
  }

  private create(n: NodeData): Unit {
    const args = [this, n.id, n.params] as const;
    switch (n.type) {
      case "clock":
        return new ClockUnit(...args);
      case "key":
        return new KeyUnit(...args);
      case "harmony":
        return new HarmonyUnit(...args);
      case "melody":
        return new MelodyUnit(...args);
      case "pedal":
        return new PedalUnit(...args);
      case "chorale":
        return new ChoraleUnit(...args);
      case "organ":
        return new OrganUnit(...args);
      case "filter":
        return new FilterUnit(...args);
      case "delay":
        return new DelayUnit(...args);
      case "reverb":
        return new ReverbUnit(...args);
      case "output":
        return new OutputUnit(...args);
    }
  }

  private portType(e: Edge): string | undefined {
    const from = this.graph.nodes.find((n) => n.id === e.from);
    if (!from) return undefined;
    return SPECS[from.type as NodeType].outputs[e.fromPort]?.type;
  }

  private reconcile() {
    const g = this.graph;
    const ids = new Set(g.nodes.map((n) => n.id));

    for (const [id, u] of this.units) {
      if (!ids.has(id)) {
        u.dispose();
        this.units.delete(id);
        this.pulses.delete(id);
      }
    }
    for (const n of g.nodes) {
      const u = this.units.get(n.id);
      if (!u) {
        this.units.set(n.id, this.create(n));
      } else if (u.params !== n.params) {
        const keyChanged =
          u instanceof KeyUnit && (u.params.root !== n.params.root || u.params.mode !== n.params.mode);
        u.setParams(n.params);
        if (keyChanged) for (const x of this.units.values()) if (x instanceof Generator) x.reset();
      }
    }

    // звуковые связи
    const want = new Map<string, Edge>();
    for (const e of g.edges) if (this.portType(e) === "audio") want.set(e.id, e);
    for (const [id, c] of this.audioEdges) {
      if (!want.has(id)) {
        try {
          if (c.from.output && c.to.input) c.from.output.disconnect(c.to.input);
        } catch {
          /* уже отключено */
        }
        this.audioEdges.delete(id);
      }
    }
    for (const [id, e] of want) {
      if (this.audioEdges.has(id)) continue;
      const a = this.units.get(e.from);
      const b = this.units.get(e.to);
      if (a?.output && b?.input) {
        a.output.connect(b.input);
        this.audioEdges.set(id, { from: a, to: b });
      }
    }

    // управляющие связи
    for (const u of this.units.values()) {
      if (u instanceof Generator) {
        u.clock = null;
        u.ctxSrc = null;
        u.sinks = [];
      }
    }
    for (const e of g.edges) {
      const type = this.portType(e);
      const from = this.units.get(e.from);
      const to = this.units.get(e.to);
      if (type === "clock" && to instanceof Generator && from instanceof ClockUnit) to.clock = from;
      else if (type === "ctx" && to instanceof Generator && isCtxProvider(from)) to.ctxSrc = from;
      else if (type === "note" && from instanceof Generator && isSink(to)) from.sinks.push(to);
    }

    const depth = (u: Generator, n = 0): number =>
      n > 16 ? n : u.ctxSrc instanceof Generator ? 1 + depth(u.ctxSrc, n + 1) : 0;
    this.genOrder = [...this.units.values()].filter((u): u is Generator => u instanceof Generator);
    this.genOrder.sort((a, b) => depth(a) - depth(b));
  }

  /* ── индикация ── */

  pulse(id: string, s: number, e: number) {
    let arr = this.pulses.get(id);
    if (!arr) this.pulses.set(id, (arr = []));
    arr.push({ s, e });
    if (arr.length > 48 && this.ctx) {
      const now = this.ctx.currentTime - 4;
      this.pulses.set(
        id,
        arr.filter((p) => p.e > now),
      );
    }
  }

  level(id: string): number {
    if (!this.ctx) return 0;
    return this.levelDeep(id, this.ctx.currentTime, 0);
  }

  private levelDeep(id: string, now: number, depth: number): number {
    const u = this.units.get(id);
    if (!u || depth > 12) return 0;
    if (u.customLevel) return u.customLevel(now);
    let best = 0;
    const arr = this.pulses.get(id);
    if (arr) {
      for (const p of arr) {
        if (now < p.s) continue;
        const v = now <= p.e ? 1 : Math.exp(-(now - p.e) * 2.5);
        if (v > best) best = v;
      }
    }
    if (u.input) {
      for (const c of this.audioEdges.values()) {
        if (c.to === u) best = Math.max(best, this.levelDeep(c.from.id, now, depth + 1));
      }
    }
    return best;
  }

  getAnalyser(): AnalyserNode | null {
    for (const u of this.units.values()) if (u instanceof OutputUnit) return u.analyser;
    return null;
  }

  status(): Status {
    if (!this.ctx) return { running: false, elapsed: 0, key: "—", chord: "—" };
    const now = this.ctx.currentTime;
    let key = "—";
    let chord = "—";
    const units = [...this.units.values()];
    const h = units.find((u): u is HarmonyUnit => u instanceof HarmonyUnit);
    const k = units.find((u): u is KeyUnit => u instanceof KeyUnit);
    const src: (Unit & CtxProvider) | undefined = h ?? k;
    const c = src ? src.getContext() : defaultCtx();
    key = `${NOTE_NAMES[c.root]} ${c.modeName.toLowerCase()}`;
    if (h) {
      const tr = h.clock ? h.clock.transport : this.defaultTransport;
      if (tr.started) chord = c.chordAt(tr.beatAt(now)).name;
    } else if (k) {
      chord = c.chordAt(0).name;
    }
    return { running: this.running, elapsed: now, key, chord };
  }
}

export const engine = new Engine();
