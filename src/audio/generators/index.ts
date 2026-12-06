import type { NodeType } from "../../core/schema";
import type { Params } from "../../graph/specTypes";
import type { ContextSource, NoteReceiver } from "../types";
import type { Unit, UnitHost } from "../unit";
import { ClockUnit } from "./clock";
import { KeyUnit } from "./key";
import { HarmonyUnit } from "./harmony";
import { MelodyUnit } from "./melody";
import { PedalUnit } from "./pedal";
import { ChoraleUnit } from "./chorale";
import { Generator } from "./generator";
import { HARMONY_MODELS, harmonyModelById, harmonyModelIndex } from "./harmonyModels";

export {
  ClockUnit,
  KeyUnit,
  HarmonyUnit,
  MelodyUnit,
  PedalUnit,
  ChoraleUnit,
  Generator,
  HARMONY_MODELS,
  harmonyModelById,
  harmonyModelIndex,
};
export type { HarmonyModel, HarmonyOpts } from "./harmonyModels";

export type GeneratorCtor = new (host: UnitHost, id: string, params: Params) => Unit;

export const GENERATOR_FACTORY: Partial<Record<NodeType, GeneratorCtor>> = {
  clock: ClockUnit,
  key: KeyUnit,
  harmony: HarmonyUnit,
  melody: MelodyUnit,
  pedal: PedalUnit,
  chorale: ChoraleUnit,
};

export type ClockLike = ClockUnit & Unit;
export type ContextUnit = Unit & ContextSource;
export type SinkUnit = Unit & NoteReceiver;
