import { Transport } from "../../core/music";
import type { Params } from "../../graph/specTypes";
import type { BeatSource, BeatTransport } from "../types";
import { Unit, type UnitHost } from "../unit";

/** Tempo source: owns the transport every downstream generator aligns to. */
export class ClockUnit extends Unit implements BeatSource {
  readonly transport = new Transport();

  constructor(host: UnitHost, id: string, params: Params) {
    super(host, id, params);
    this.onParams();
  }

  protected override onParams(): void {
    this.transport.bpm = this.num("bpm");
  }

  getTransport(): BeatTransport {
    return this.transport;
  }

  override customLevel(now: number): number {
    if (!this.transport.started) return 0;
    const beat = this.transport.beatAt(now);
    if (beat < 0) return 0;
    return Math.exp(-(beat - Math.floor(beat)) * 5);
  }
}
