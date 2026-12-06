/**
 * Types describing the node catalogue (the "plugin registry" of the patch).
 * Split from the catalogue itself so consumers only import types when possible.
 */
import type { NodeType } from "../core/schema";

export type Params = Record<string, number | number[]>;
export type ParamValue = number | number[];

export type PortType = "clock" | "ctx" | "note" | "audio";

/** Human names for port types, shared by the legend and the context menu. */
export const PORT_TYPE_LABEL: Readonly<Record<PortType, string>> = Object.freeze({
  clock: "темп",
  ctx: "лад",
  note: "ноты",
  audio: "звук",
});

export interface PortSpec {
  readonly name: string;
  readonly type: PortType;
  /** Multiple edges may share this input. */
  readonly multi?: boolean;
}

export interface SliderSpec {
  readonly kind: "slider";
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly def: number;
  readonly step?: number;
  readonly log?: boolean;
  readonly unit?: string;
  readonly dec?: number;
  readonly pct?: boolean;
}

export interface ChoiceSpec {
  readonly kind: "choice";
  readonly key: string;
  readonly label: string;
  readonly options: readonly string[];
  readonly def: number;
  /** Extra params applied when an option is chosen. */
  readonly apply?: (index: number) => Params | null;
}

export interface BarsSpec {
  readonly kind: "bars";
  readonly key: string;
  readonly def: readonly number[];
  /** Params applied when the user edits the drawbars manually. */
  readonly touch?: Params;
}

export type ParamSpec = SliderSpec | ChoiceSpec | BarsSpec;

export interface NodeSpec {
  readonly type: NodeType;
  readonly title: string;
  readonly category: string;
  readonly width: number;
  readonly inputs: readonly PortSpec[];
  readonly outputs: readonly PortSpec[];
  readonly params: readonly ParamSpec[];
  readonly extra?: "spectrum" | "waveform" | "spectrogram";
}
