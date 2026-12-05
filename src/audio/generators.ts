import { Unit } from "./unit";
import type { Engine } from "./engine";
import type { Params } from "../graph/spec";
import {
  Transport,
  buildKeyCtx,
  chordName,
  clamp,
  defaultCtx,
  degToSemi,
  mod,
  pick,
  rand,
  randInt,
  toMidi,
  weighted,
  type Chord,
  type CtxProvider,
  type MusicCtx,
  type NoteSink,
  type Win,
} from "./music";

/* ───────────── Темп ───────────── */

export class ClockUnit extends Unit {
  transport = new Transport();

  constructor(engine: Engine, id: string, params: Params) {
    super(engine, id, params);
    this.onParams();
  }

  protected onParams() {
    this.transport.bpm = this.num("bpm");
  }

  customLevel(now: number) {
    if (!this.transport.started) return 0;
    const b = this.transport.beatAt(now);
    if (b < 0) return 0;
    return Math.exp(-(b - Math.floor(b)) * 5);
  }
}

/* ───────────── Лад ───────────── */

export class KeyUnit extends Unit implements CtxProvider {
  getContext(): MusicCtx {
    return buildKeyCtx(this.num("root"), this.num("mode"));
  }
  customLevel() {
    return 0.3;
  }
}

/* ───────────── Базовый генератор ───────────── */

export abstract class Generator extends Unit {
  clock: ClockUnit | null = null;
  ctxSrc: CtxProvider | null = null;
  sinks: NoteSink[] = [];
  nextBeat = 0;

  abstract run(win: Win): void;

  /** Сброс расписания (например, при смене лада) */
  reset() {
    this.nextBeat = 0;
  }

  protected upstream(): MusicCtx {
    return this.ctxSrc ? this.ctxSrc.getContext() : defaultCtx();
  }

  protected emit(midi: number, time: number, dur: number, vel: number) {
    for (const s of this.sinks) s.noteOn(midi, time, dur, vel);
    this.engine.pulse(this.id, time, time + dur);
  }

  protected timeOf(win: Win, beat: number) {
    return win.t0 + ((beat - win.b0) * 60) / win.bpm;
  }
}

/* ───────────── Гармония ───────────── */

// Вероятности переходов между ступенями (строка — откуда, столбец — куда)
const TRANS: number[][] = [
  [0.0, 1.2, 1.5, 3.0, 2.5, 3.0, 2.0],
  [4.0, 0.0, 0.5, 1.0, 1.5, 1.0, 1.0],
  [2.0, 0.5, 0.0, 2.0, 1.5, 3.0, 2.0],
  [3.0, 1.0, 1.0, 0.0, 3.0, 2.0, 1.5],
  [4.0, 1.0, 1.0, 1.5, 0.0, 3.0, 1.0],
  [2.5, 1.0, 2.0, 2.0, 3.0, 0.0, 3.0],
  [3.0, 0.7, 2.0, 2.0, 2.5, 2.0, 0.0],
];

export class HarmonyUnit extends Generator implements CtxProvider {
  segs: Chord[] = [];

  reset() {
    super.reset();
    this.segs = [];
  }

  getContext(): MusicCtx {
    const up = this.upstream();
    return {
      root: up.root,
      scale: up.scale,
      modeName: up.modeName,
      chordAt: (beat) => this.chordAt(beat, up),
    };
  }

  chordAt(beat: number, up: MusicCtx): Chord {
    const segs = this.segs;
    if (segs.length === 0) return up.chordAt(beat);
    for (let i = segs.length - 1; i >= 0; i--) if (segs[i].start <= beat) return segs[i];
    return segs[0];
  }

  run(win: Win) {
    const up = this.upstream();
    if (this.segs.length && this.segs[this.segs.length - 1].end < win.b0) this.segs = [];
    let lastEnd = this.segs.length ? this.segs[this.segs.length - 1].end : win.b0;
    let guard = 0;
    while (lastEnd < win.b1 + 1 && guard++ < 16) {
      const prev = this.segs.length ? this.segs[this.segs.length - 1].degree : -1;
      const seg = this.makeChord(lastEnd, prev, up);
      this.segs.push(seg);
      lastEnd = seg.end;
      const t = this.timeOf(win, seg.start);
      this.engine.pulse(this.id, t, t + 1.4);
    }
    while (this.segs.length > 3 && this.segs[1].start < win.b0 - 8) this.segs.shift();
  }

  private makeChord(start: number, prevDeg: number, up: MusicCtx): Chord {
    const wander = this.num("wander");
    const tension = this.num("tension");
    const open = this.num("open");
    const len = this.num("length");

    const deg =
      prevDeg < 0
        ? 0
        : weighted(
            TRANS[prevDeg]
              .map((w, j) => [j, w * (j === 0 ? 1 + (1 - wander) * 3 : 1)] as [number, number])
              .filter(([, w]) => w > 0),
          );

    const S = (d: number) => degToSemi(up.scale, d);
    const r = Math.random();
    let semis: number[];
    if (r < open) {
      semis = [S(deg), S(deg + 4), S(deg) + 12];
    } else {
      let degs = [deg, deg + 2, deg + 4];
      if (r < open + tension * 0.45) {
        const t = Math.random();
        if (t < 0.35) degs = [deg, deg + 1, deg + 4];
        else if (t < 0.6) degs = [deg, deg + 3, deg + 4];
        else degs = [deg, deg + 2, deg + 4, deg + 6];
      } else if (Math.random() < tension * 0.3) {
        degs.push(deg + 6);
      }
      semis = degs.map(S);
    }

    const factor = prevDeg < 0 ? 1 : weighted<number>([[1, 6], [1.5, 1.5], [0.75, 1.5]]);
    const beats = Math.max(3, Math.round(len * factor));
    return { degree: deg, semis, name: chordName(up.root, semis), start, end: start + beats };
  }
}

/* ───────────── Мелодия ───────────── */

interface Step {
  d: number;
  dur: number;
}

function pickDur(target: number): number {
  const opts = [0.5, 1, 1.5, 2, 3, 4];
  const spread = 0.6 * target + 0.3;
  return weighted(opts.map((o) => [o, Math.exp(-(((o - target) / spread) ** 2)) + 0.02] as [number, number]));
}

function stepDelta(): number {
  return weighted<number>([
    [-1, 0.34],
    [1, 0.28],
    [-2, 0.12],
    [2, 0.1],
    [0, 0.05],
    [-3, 0.04],
    [3, 0.03],
    [-4, 0.02],
    [4, 0.02],
  ]);
}

function snapDeg(deg: number, chord: Chord, scale: number[]): number {
  const pcs = new Set(chord.semis.map((s) => mod(s, 12)));
  for (const off of [0, 1, -1, 2, -2]) {
    if (pcs.has(mod(degToSemi(scale, deg + off), 12))) return deg + off;
  }
  return deg;
}

export class MelodyUnit extends Generator {
  steps: Step[] = [];
  lastStart = 0;
  queue: { deg: number; dur: number; anchor: boolean }[] = [];

  reset() {
    super.reset();
    this.queue = [];
  }

  run(win: Win) {
    const up = this.upstream();
    const spb = 60 / win.bpm;
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;
    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 64) {
      if (this.queue.length === 0) this.compose(this.nextBeat);
      const n = this.queue.shift()!;
      const beat = this.nextBeat;
      let deg = n.deg;
      if (n.anchor) deg = snapDeg(deg, up.chordAt(beat), up.scale);
      const midi = toMidi(up.root, degToSemi(up.scale, deg), 0);
      this.emit(midi, win.t0 + (beat - win.b0) * spb, n.dur * spb * 0.97, rand(0.55, 0.95));
      this.nextBeat += n.dur;
      if (this.queue.length === 0) this.nextBeat += this.restLen(beat);
    }
  }

  private restLen(beat: number): number {
    const e = this.num("evolve");
    const f = 1 + Math.sin(beat * 0.013 + 1) * 0.6 * e;
    if (Math.random() < 0.15) return 0;
    return Math.round((1 + rand(0, 9) * this.num("rest") * f) * 2) / 2;
  }

  private compose(beat: number) {
    const e = this.num("evolve");
    const range = this.num("range");
    const center = 7 * this.num("octave") + Math.round(Math.sin(beat * 0.021) * 3 * e);
    const density = clamp(this.num("density") + Math.sin(beat * 0.017 + 2) * 0.25 * e, 0, 1);
    const target = 3.6 - (3.6 - 0.8) * density;
    const lo = center - Math.floor(range / 2);
    const hi = lo + range;

    let steps: Step[];
    let start: number;
    if (this.steps.length > 0 && Math.random() < this.num("memory")) {
      steps = this.mutate(this.steps, target);
      start = this.lastStart + weighted<number>([[0, 4], [2, 1.5], [-2, 1.5], [1, 1], [-1, 1], [4, 0.6], [-4, 0.6]]);
    } else {
      steps = this.fresh(target);
      const spread = Math.max(1, Math.floor(range / 3));
      start = center + randInt(-spread, spread);
    }
    start = clamp(start, lo, hi);
    this.steps = steps;
    this.lastStart = start;

    let cur = start;
    this.queue = steps.map((s, i) => {
      if (i > 0) {
        cur += s.d;
        if (cur > hi) cur = hi - 1;
        if (cur < lo) cur = lo + 1;
      }
      return { deg: cur, dur: s.dur, anchor: i === 0 || i === steps.length - 1 };
    });
  }

  private fresh(target: number): Step[] {
    const n = randInt(3, 7);
    const s: Step[] = [];
    for (let i = 0; i < n; i++) s.push({ d: i === 0 ? 0 : stepDelta(), dur: pickDur(target) });
    s[n - 1].dur *= pick([1.5, 2, 2]);
    return s;
  }

  private mutate(src: Step[], target: number): Step[] {
    const s = src.map((x) => ({ ...x }));
    const r = Math.random();
    if (r < 0.45) {
      s[randInt(1, s.length - 1)].d = pick([-2, -1, 1, 2]);
    } else if (r < 0.7) {
      s[randInt(0, s.length - 1)].dur = pickDur(target);
    } else if (r < 0.85 && s.length > 3) {
      s.splice(randInt(1, s.length - 2), 1);
    } else if (s.length < 8) {
      s.splice(randInt(1, s.length), 0, { d: pick([-1, 1, -2, 2]), dur: pickDur(target) });
    }
    return s;
  }
}

/* ───────────── Педаль ───────────── */

export class PedalUnit extends Generator {
  run(win: Win) {
    const up = this.upstream();
    const spb = 60 / win.bpm;
    const mode = this.num("mode");
    const octave = this.num("octave");
    const fifth = this.num("fifth") === 1;
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;
    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 32) {
      const beat = this.nextBeat;
      const chord = up.chordAt(beat);
      let hold: number;
      let semi: number;
      let dur: number;
      if (mode === 1) {
        hold = 16 - mod(beat, 16);
        if (hold < 2) hold += 16;
        semi = 0;
        dur = hold + 0.2;
      } else if (mode === 2) {
        hold = 2;
        semi = chord.semis[0];
        dur = 1.7;
      } else {
        hold = Math.max(1, chord.end - beat);
        semi = chord.semis[0];
        dur = hold + 0.2;
      }
      if (semi > 6) semi -= 12;
      const t = win.t0 + (beat - win.b0) * spb;
      const midi = toMidi(up.root, semi, octave);
      this.emit(midi, t, dur * spb, 0.9);
      if (fifth) {
        const r0 = chord.semis[0];
        const f = chord.semis.find((s) => [6, 7, 8].includes(mod(s - r0, 12)));
        const fi = mode === 1 ? 7 : f !== undefined ? mod(f - r0, 12) : 7;
        this.emit(midi + fi, t, dur * spb, 0.55);
      }
      this.nextBeat += hold;
    }
  }
}

/* ───────────── Хорал ───────────── */

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const rec = (cur: number[], rest: number[]) => {
    if (rest.length === 0) {
      out.push(cur);
      return;
    }
    rest.forEach((v, i) => rec([...cur, v], rest.filter((_, j) => j !== i)));
  };
  rec([], Array.from({ length: n }, (_, i) => i));
  return out;
}

const PERMS: Record<number, number[][]> = { 3: permutations(3), 4: permutations(4) };

function nearestPitch(pc: number, target: number, lo: number, hi: number): number {
  let best = lo + mod(pc - lo, 12);
  for (let m = lo; m <= hi; m++) {
    if (mod(m, 12) === pc && Math.abs(m - target) < Math.abs(best - target)) best = m;
  }
  return best;
}

export class ChoraleUnit extends Generator {
  prev: number[] = [];

  reset() {
    super.reset();
    this.prev = [];
  }

  run(win: Win) {
    const up = this.upstream();
    const spb = 60 / win.bpm;
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;
    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 16) {
      const beat = this.nextBeat;
      const chord = up.chordAt(beat);
      const V = clamp(Math.round(this.num("voices")), 3, 4);
      const center = 12 * (this.num("octave") + 1) + 6;
      const voicing = this.voice(chord, up, center, V);
      const order = voicing.map((_, i) => i).sort(() => Math.random() - 0.5);
      const stagger = this.num("stagger");
      const remain = Math.max(1, chord.end - beat);
      order.forEach((vi, k) => {
        const off = stagger * k * 0.8;
        const dur = Math.max(1, remain + 0.4 - off);
        this.emit(voicing[vi], win.t0 + (beat + off - win.b0) * spb, dur * spb, rand(0.65, 0.9));
      });
      this.nextBeat = Math.max(chord.end, beat + 0.5);
    }
  }

  private voice(chord: Chord, up: MusicCtx, center: number, V: number): number[] {
    const tones: number[] = [];
    for (const s of chord.semis) {
      const pc = mod(up.root + s, 12);
      if (!tones.includes(pc)) tones.push(pc);
    }
    if (tones.length > V) tones.splice(2, 1);
    while (tones.length > V) tones.pop();
    for (let i = 0; tones.length < V; i++) tones.push(tones[i % tones.length]);

    const lo = center - 8;
    const hi = center + 9;
    const prev =
      this.prev.length === V
        ? this.prev
        : Array.from({ length: V }, (_, i) => Math.round(lo + ((hi - lo) * (i + 0.5)) / V));

    let best = prev;
    let bestCost = Infinity;
    for (const perm of PERMS[V]) {
      const res: number[] = [];
      let cost = Math.random() * 1.5;
      for (let i = 0; i < V; i++) {
        const m = nearestPitch(tones[perm[i]], prev[i], lo, hi);
        cost += Math.abs(m - prev[i]);
        if (res.includes(m)) cost += 20;
        res.push(m);
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = res;
      }
    }
    this.prev = best;
    return best;
  }
}
