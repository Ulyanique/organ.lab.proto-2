import type { MusicCtx, Win } from "../../core/music";
import type { BeatSource, ContextSource, NoteReceiver } from "../types";
import { Unit } from "../unit";

/**
 * Base class for musical generators.
 *
 * A generator converts beat windows from an upstream clock into scheduled
 * notes. It receives a {@link Win} each engine tick and emits every event whose
 * time falls inside that window — nothing earlier, nothing substantially later,
 * so the audio graph stays glitch-free.
 */
export abstract class Generator extends Unit {
  clock: BeatSource | null = null;
  contextSource: ContextSource | null = null;
  readonly sinks: NoteReceiver[] = [];
  /** First beat this generator still has to schedule. */
  protected nextBeat = 0;

  abstract run(win: Win): void;

  /** Clear scheduled state — used when the harmonic context changes. */
  reset(): void {
    this.nextBeat = 0;
  }

  protected upstream(): MusicCtx | null {
    return this.contextSource ? this.contextSource.getContext() : null;
  }

  protected emit(midi: number, time: number, duration: number, velocity: number): void {
    for (const sink of this.sinks) sink.noteOn(midi, time, duration, velocity);
    this.host.pulse(this.id, time, time + duration);
  }

  protected timeOf(win: Win, beat: number): number {
    return win.t0 + ((beat - win.b0) * 60) / win.bpm;
  }

  protected secondsPerBeat(win: Win): number {
    return 60 / win.bpm;
  }
}
