import { chordName, type Chord, type MusicCtx, type Win } from "../../core/music";
import { clamp } from "../../core/math";
import { globalRng, type Rng } from "../../core/random";
import type { ContextSource } from "../types";
import type { UnitHost } from "../unit";
import type { Params } from "../../graph/specTypes";
import { Generator } from "./generator";
import { harmonyModelByIndex, type HarmonyModel, type HarmonyOpts } from "./harmonyModels";

const MAX_AHEAD_BEATS = 1;
const SEGMENT_KEEP_BEHIND = 8;

export interface HarmonyDeps {
  readonly rng?: Rng;
}

/**
 * Harmony generator with a pluggable model behind it.
 *
 * The engine loop (segment bookkeeping, look-ahead trimming, pulse
 * emissions) stays in `HarmonyUnit`; the choice of the next chord is
 * delegated to a `HarmonyModel` strategy — Markov chain, functional
 * harmony or a static drone.
 */
export class HarmonyUnit extends Generator implements ContextSource {
  private segments: Chord[] = [];
  private model: HarmonyModel;
  private readonly rng: Rng;

  constructor(host: UnitHost, id: string, params: Params, deps: HarmonyDeps = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
    this.model = harmonyModelByIndex(this.num("model"));
  }

  protected override onParams(): void {
    super.onParams();
    const next = harmonyModelByIndex(this.num("model"));
    if (next.id !== this.model.id) this.model = next;
  }

  override reset(): void {
    super.reset();
    this.segments = [];
  }

  /** Most recent chord sequence, oldest first (for tests/inspection). */
  getSegments(): readonly Chord[] {
    return this.segments;
  }

  getContext(): MusicCtx {
    const up = this.upstream() ?? fallbackCtx;
    return {
      root: up.root,
      scale: up.scale,
      modeName: up.modeName,
      chordAt: (beat) => this.chordAt(beat, up),
    };
  }

  chordAt(beat: number, upstream: MusicCtx): Chord {
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].start <= beat) return this.segments[i];
    }
    return this.segments[0] ?? upstream.chordAt(beat);
  }

  /** The model currently in use, exposed for tests and telemetry. */
  get harmonyModel(): HarmonyModel {
    return this.model;
  }

  run(win: Win): void {
    const upstream = this.upstream() ?? fallbackCtx;
    if (this.segments.length > 0 && this.lastEnd() < win.b0) this.segments = [];

    let end = this.segments.length > 0 ? this.lastEnd() : win.b0;
    let guard = 0;
    while (end < win.b1 + MAX_AHEAD_BEATS && guard++ < 16) {
      const previousDegree = this.segments.length > 0 ? this.lastDegree() : -1;
      const chord = this.model.nextChord(end, previousDegree, upstream, this.rng, this.opts());
      this.segments.push(chord);
      end = chord.end;
      const time = this.timeOf(win, chord.start);
      this.host.pulse(this.id, time, time + 1.4);
    }

    // Trim history that can no longer be queried.
    while (this.segments.length > 3 && this.segments[1].start < win.b0 - SEGMENT_KEEP_BEHIND) {
      this.segments.shift();
    }
  }

  private lastEnd(): number {
    return this.segments[this.segments.length - 1].end;
  }

  private lastDegree(): number {
    return this.segments[this.segments.length - 1].degree;
  }

  /** Shared parameter bundle handed to the active model. */
  private opts(): HarmonyOpts {
    return {
      wander: clamp(this.num("wander"), 0, 1),
      tension: clamp(this.num("tension"), 0, 1),
      open: clamp(this.num("open"), 0, 1),
      length: clamp(this.num("length"), 4, 24),
    };
  }
}

/** Neutral context used before any key/harmony is wired up. */
const fallbackCtx = {
  root: 0,
  scale: [0, 2, 3, 5, 7, 8, 10],
  modeName: "Фригийский",
  chordAt: (beat: number): Chord => ({
    degree: 0,
    semis: [0, 3, 7],
    name: chordName(0, [0, 3, 7]),
    start: Math.floor(beat / 8) * 8,
    end: Math.floor(beat / 8) * 8 + 8,
  }),
} satisfies MusicCtx;
