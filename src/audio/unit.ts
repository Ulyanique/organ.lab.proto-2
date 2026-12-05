import type { Params } from "../graph/specTypes";

/**
 * Service graph access that a unit needs from its engine.
 *
 * Units intentionally do not depend on the concrete {@link Engine} class, which
 * keeps them unit-testable with a tiny fake and prevents circular imports.
 */
export interface UnitHost {
  readonly audio: AudioContext;
  readonly master: GainNode;
  readonly noise: AudioBuffer;
  /** Register an activity pulse for telemetry. */
  pulse(nodeId: string, start: number, end: number): void;
}

/**
 * Base class for everything that lives inside the patch: sound sources,
 * effects and musical generators.
 */
export abstract class Unit {
  readonly id: string;
  protected params: Params;
  /** Audio inlet, when the unit can receive sound. */
  input?: AudioNode;
  /** Audio outlet, when the unit can produce sound. */
  output?: AudioNode;

  constructor(
    protected readonly host: UnitHost,
    id: string,
    params: Params,
  ) {
    this.id = id;
    this.params = params;
  }

  getParams(): Params {
    return this.params;
  }

  setParams(params: Params): void {
    this.params = params;
    this.onParams();
  }

  /** React to parameter changes. Overrides must be cheap and idempotent. */
  protected onParams(): void {}

  /** Typed numeric parameter accessor. */
  protected num(key: string): number {
    const value = this.params[key];
    return typeof value === "number" ? value : 0;
  }

  /** Optional self-computed activity indicator (overrides pulse decay). */
  customLevel?(now: number): number;

  /** Release every audio node owned by this unit. */
  dispose(): void {}
}
