/**
 * Node catalogue and layout geometry.
 *
 * The individual node descriptions live under `./specs/*` (one file per
 * category) and are stitched together here. Everything exported from this
 * module is pure data or pure functions.
 */
import type { NodeType } from "../core/schema";
import type { NodeSpec, Params } from "./specTypes";
import { TIME_AND_KEY_SPECS } from "./specs/timeAndKey";
import { GENERATOR_SPECS } from "./specs/generators";
import { SOUND_SPECS } from "./specs/sound";
import { OUTPUT_SPECS } from "./specs/output";

export * from "./specTypes";
export { FOOTAGES, ORGAN_PRESETS } from "./specs/sound";
export type { OrganPreset } from "./specs/sound";
export { IN_CLOCK, IN_CTX } from "./specs/timeAndKey";

const ALL_SPECS: readonly NodeSpec[] = [
  ...TIME_AND_KEY_SPECS,
  ...GENERATOR_SPECS,
  ...SOUND_SPECS,
  ...OUTPUT_SPECS,
];

export const SPECS: Readonly<Record<NodeType, NodeSpec>> = Object.freeze(
  Object.fromEntries(ALL_SPECS.map((spec) => [spec.type, spec])) as Record<NodeType, NodeSpec>,
);

export const SPEC_LIST: readonly NodeSpec[] = ALL_SPECS;

export const CATEGORIES: readonly string[] = [...new Set(ALL_SPECS.map((spec) => spec.category))];

/* ── vertical layout tokens (also used by the node renderer) ── */
export const HEADER_H = 28;
export const ROW_H = 20;
export const PORT_PAD = 6;
export const SLIDER_H = 26;
export const CHOICE_H = 26;
export const BARS_H = 92;
export const SPECTRUM_H = 52;

export function portsHeight(spec: NodeSpec): number {
  const rows = Math.max(spec.inputs.length, spec.outputs.length);
  return rows === 0 ? 0 : rows * ROW_H + PORT_PAD * 2;
}

export function nodeHeight(spec: NodeSpec): number {
  let height = HEADER_H + portsHeight(spec) + 12;
  for (const param of spec.params) {
    height += param.kind === "slider" ? SLIDER_H : param.kind === "choice" ? CHOICE_H : BARS_H;
  }
  if (spec.extra === "spectrum") height += SPECTRUM_H + 6;
  return height;
}

export function portY(index: number): number {
  return HEADER_H + PORT_PAD + index * ROW_H + ROW_H / 2;
}

/** Fresh parameter object for a node type, with copies of array-valued defaults. */
export function defaultParams(type: NodeType): Params {
  const out: Params = {};
  for (const param of SPECS[type].params) {
    out[param.key] = param.kind === "bars" ? [...param.def] : param.def;
  }
  return out;
}
