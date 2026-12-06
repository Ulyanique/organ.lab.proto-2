import type { MusicCtx, Win } from "../core/music";

/** Telemetry shown in the header/footer. */
export interface EngineStatus {
  running: boolean;
  elapsed: number;
  key: string;
  chord: string;
  /** Currently sounding voices (best-effort). */
  voices: number;
  /** Maximum main-thread scheduler delay in the last five seconds, not CPU usage. */
  schedulerDelayMs: number | null;
  /** At least three separated late-delivery episodes in the recent window. */
  schedulerWarning: boolean;
}

/** A beat/time transport (implemented by {@link Transport} and by clocks). */
export interface BeatTransport {
  bpm: number;
  readonly started: boolean;
  beatAt(time: number): number;
  /** Advance to `now + ahead` and return the due window, if any. */
  step(now: number, ahead: number): Win | null;
}

/** Clock that generators align to. */
export interface BeatSource {
  getTransport(): BeatTransport;
}

/** Harmonic context provider — implemented by key/harmony units. */
export interface ContextSource {
  getContext(): MusicCtx;
}

/** Note receiver — implemented by organ units. */
export interface NoteReceiver {
  noteOn(midi: number, time: number, duration: number, velocity: number): void;
}

export interface AudioTelemetry {
  /** Per-node activity in 0..1, or 0 when silent. */
  level(nodeId: string): number;
  /** Amplitude analyser at the output, if one exists. */
  analyser(): AnalyserNode | null;
}
