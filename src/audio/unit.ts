import type { Params } from "../graph/spec";
import type { Engine } from "./engine";

export abstract class Unit {
  engine: Engine;
  id: string;
  params: Params;
  input?: AudioNode;
  output?: AudioNode;

  constructor(engine: Engine, id: string, params: Params) {
    this.engine = engine;
    this.id = id;
    this.params = params;
  }

  setParams(p: Params) {
    this.params = p;
    this.onParams();
  }

  protected onParams() {}

  protected num(key: string): number {
    return this.params[key] as number;
  }

  /** Индикатор активности узла (0..1), если узел сам его вычисляет */
  customLevel?(now: number): number;

  dispose() {}
}
