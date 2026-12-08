/**
 * Factory patches ("Крипта", "Ночная служба", "Бездна") in stock organ-lab form.
 */
import type { Params } from "./specTypes";
import type { Edge, Graph } from "./types";
import { defaultParams, nodeHeight, SPECS } from "./spec";

export interface PresetDef {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  build: () => Graph;
}

interface Cfg {
  clock: Params;
  key: Params;
  harmony: Params;
  pedal: Params;
  chorale: Params;
  melody: Params;
  organLow: Params;
  organHigh: Params;
  filter: Params;
  delay: Params;
  reverb: Params;
  output: Params;
}

type NodeTuple = [id: string, type: string, x: number, y: number, params: Params];

function buildEdge(from: string, fromPort: number, to: string, toPort: number): Edge {
  return { id: `${from}->${to}:${fromPort}.${toPort}`, from, fromPort, to, toPort };
}

/** Deterministic factory graph — ids are stable so presets diff cleanly in tests. */
function patch(c: Cfg): Graph {
  const layout: NodeTuple[] = [
    ["clock", "clock", 24, 40, c.clock],
    ["key", "key", 24, 152, c.key],
    ["harm", "harmony", 226, 40, c.harmony],
    ["ped", "pedal", 448, 30, c.pedal],
    ["cho", "chorale", 448, 216, c.chorale],
    ["mel", "melody", 448, 402, c.melody],
    ["orgL", "organ", 670, 30, c.organLow],
    ["orgH", "organ", 670, 30 + nodeHeight(SPECS.organ) + 28, c.organHigh],
    ["flt", "filter", 928, 60, c.filter],
    ["dly", "delay", 1134, 120, c.delay],
    ["rev", "reverb", 1340, 180, c.reverb],
    ["out", "output", 1546, 240, c.output],
  ];
  const nodes = layout.map(([id, type, x, y, params]) => ({
    id,
    type: type as Graph["nodes"][number]["type"],
    x,
    y,
    params:
      type === "organ" || type === "melody" ? { ...defaultParams(type), ...params } : { ...params },
  }));
  const edges: Edge[] = [
    buildEdge("clock", 0, "harm", 0),
    buildEdge("key", 0, "harm", 1),
    buildEdge("clock", 0, "ped", 0),
    buildEdge("clock", 0, "cho", 0),
    buildEdge("clock", 0, "mel", 0),
    buildEdge("harm", 0, "ped", 1),
    buildEdge("harm", 0, "cho", 1),
    buildEdge("harm", 0, "mel", 1),
    buildEdge("ped", 0, "orgL", 0),
    buildEdge("cho", 0, "orgL", 0),
    buildEdge("mel", 0, "orgH", 0),
    buildEdge("orgL", 0, "flt", 0),
    buildEdge("orgH", 0, "flt", 0),
    buildEdge("flt", 0, "dly", 0),
    buildEdge("dly", 0, "rev", 0),
    buildEdge("rev", 0, "out", 0),
  ];
  return { nodes, edges };
}

export const PRESETS: readonly PresetDef[] = [
  {
    id: "crypt",
    name: "Крипта",
    description: "Медленный фригийский патч с педалью и хоралом",
    build: () =>
      patch({
        clock: { bpm: 48 },
        key: { root: 2, mode: 0 },
        harmony: { length: 8, wander: 0.55, tension: 0.35, open: 0.3, model: 0 },
        pedal: { mode: 0, octave: 2, fifth: 1 },
        chorale: { octave: 3, voices: 3, stagger: 0.6 },
        melody: {
          density: 0.3,
          octave: 4,
          range: 9,
          rest: 0.5,
          memory: 0.6,
          evolve: 0.5,
          contour: 1,
          rhythm: 0,
          phraseGaps: 0.15,
          chordTones: 0.45,
          expression: 0.3,
        },
        organLow: {
          preset: 0,
          temperament: 2,
          swell: 0.8,
          wind: 0.45,
          bars: [8, 2, 6, 3, 0, 1, 0, 0, 0],
          coupler4: 0,
          coupler16: 0,
          attack: 1.1,
          release: 3,
          tone: 1700,
          ensemble: 0.55,
          tremulant: 0.2,
          chiff: 0.05,
          level: 0.85,
        },
        organHigh: {
          preset: 2,
          temperament: 1,
          swell: 0.9,
          wind: 0.25,
          bars: [2, 0, 8, 3, 0, 2, 0, 0, 0],
          coupler4: 0,
          coupler16: 0,
          attack: 0.35,
          release: 2.2,
          tone: 2800,
          ensemble: 0.45,
          tremulant: 0.3,
          chiff: 0.25,
          level: 0.7,
        },
        filter: { cutoff: 2600, q: 0.9, move: 0.3 },
        delay: { time: 0.9, feedback: 0.45, mix: 0.22 },
        reverb: { decay: 11, damp: 0.6, mix: 0.55 },
        output: { level: 0.7 },
      }),
  },
  {
    id: "night-office",
    name: "Ночная служба",
    description: "Гармонический минор, четыре голоса, умеренный темп",
    build: () =>
      patch({
        clock: { bpm: 58 },
        key: { root: 9, mode: 3 },
        harmony: { length: 12, wander: 0.7, tension: 0.5, open: 0.15, model: 0 },
        pedal: { mode: 1, octave: 2, fifth: 1 },
        chorale: { octave: 4, voices: 4, stagger: 0.3 },
        melody: {
          density: 0.5,
          octave: 4,
          range: 11,
          rest: 0.35,
          memory: 0.7,
          evolve: 0.6,
          contour: 2,
          rhythm: 3,
          phraseGaps: 0.1,
          chordTones: 0.4,
          expression: 0.4,
          articulation: 0.2,
        },
        organLow: {
          preset: 1,
          temperament: 2,
          swell: 0.75,
          wind: 0.4,
          bars: [4, 0, 8, 6, 3, 4, 0, 2, 1],
          coupler4: 0,
          coupler16: 0,
          attack: 0.9,
          release: 3.2,
          tone: 2400,
          ensemble: 0.6,
          tremulant: 0.15,
          chiff: 0.1,
          level: 0.75,
        },
        organHigh: {
          preset: 4,
          temperament: 0,
          swell: 0.85,
          wind: 0.3,
          bars: [8, 5, 8, 8, 6, 7, 5, 4, 5],
          coupler4: 0,
          coupler16: 0,
          attack: 0.5,
          release: 2.8,
          tone: 3200,
          ensemble: 0.55,
          tremulant: 0.35,
          chiff: 0.3,
          level: 0.5,
        },
        filter: { cutoff: 3400, q: 1.1, move: 0.4 },
        delay: { time: 1.1, feedback: 0.5, mix: 0.2 },
        reverb: { decay: 14, damp: 0.5, mix: 0.6 },
        output: { level: 0.65 },
      }),
  },
  {
    id: "abyss",
    name: "Бездна",
    description: "Локрийский лад, предельно низкий регистр, длинный реверб",
    build: () =>
      patch({
        clock: { bpm: 38 },
        key: { root: 1, mode: 5 },
        harmony: { length: 12, wander: 0.4, tension: 0.6, open: 0.5, model: 0 },
        pedal: { mode: 2, octave: 1, fifth: 0 },
        chorale: { octave: 3, voices: 3, stagger: 1 },
        melody: {
          density: 0.15,
          octave: 3,
          range: 8,
          rest: 0.8,
          memory: 0.8,
          evolve: 0.7,
          contour: 3,
          rhythm: 0,
          phraseGaps: 0.3,
          chordTones: 0.25,
          expression: 0.25,
        },
        organLow: {
          preset: 3,
          temperament: 0,
          swell: 0.85,
          wind: 0.3,
          bars: [8, 7, 4, 0, 0, 0, 0, 0, 0],
          coupler4: 0,
          coupler16: 0,
          attack: 1.8,
          release: 4.5,
          tone: 1300,
          ensemble: 0.7,
          tremulant: 0.1,
          chiff: 0,
          level: 0.9,
        },
        organHigh: {
          preset: 5,
          temperament: 0,
          swell: 0.85,
          wind: 0.3,
          bars: [6, 0, 8, 7, 6, 7, 6, 5, 4],
          coupler4: 0,
          coupler16: 0,
          attack: 0.9,
          release: 4,
          tone: 1500,
          ensemble: 0.5,
          tremulant: 0.4,
          chiff: 0.1,
          level: 0.45,
        },
        filter: { cutoff: 1500, q: 1.4, move: 0.6 },
        delay: { time: 1.4, feedback: 0.6, mix: 0.3 },
        reverb: { decay: 18, damp: 0.75, mix: 0.65 },
        output: { level: 0.7 },
      }),
  },
];

export const DEFAULT_PRESET = PRESETS[0];

export const buildDefaultGraph = (): Graph => DEFAULT_PRESET.build();
