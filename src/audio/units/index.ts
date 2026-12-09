import type { NodeType } from "../../core/schema";
import type { Params } from "../../graph/specTypes";
import type { Unit, UnitHost } from "../unit";
import { OrganUnit } from "./organ";
import { DelayUnit, FilterUnit, ReverbUnit, buildImpulseResponse } from "./effects";
import { OutputUnit } from "./output";
import { VisualizerUnit } from "./visualizer";

export { OrganUnit, FilterUnit, DelayUnit, ReverbUnit, OutputUnit, buildImpulseResponse };

export type UnitCtor = new (host: UnitHost, id: string, params: Params) => Unit;

export const SOUND_FACTORY: Partial<Record<NodeType, UnitCtor>> = {
  organ: OrganUnit,
  filter: FilterUnit,
  delay: DelayUnit,
  reverb: ReverbUnit,
  output: OutputUnit,
  spectrum: VisualizerUnit,
  scope: VisualizerUnit,
  spectrogram: VisualizerUnit,
};
