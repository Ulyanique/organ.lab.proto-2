import { MODES, NOTE_NAMES } from "../../core/music";
import type { NodeSpec, PortSpec } from "../specTypes";

export const IN_CLOCK: PortSpec = { name: "темп", type: "clock" };
export const IN_CTX: PortSpec = { name: "лад", type: "ctx" };

export const TIME_AND_KEY_SPECS: readonly NodeSpec[] = [
  {
    type: "clock",
    title: "Темп",
    category: "Время и лад",
    width: 180,
    inputs: [],
    outputs: [{ name: "темп", type: "clock" }],
    params: [
      {
        kind: "slider",
        key: "bpm",
        label: "Темп",
        min: 24,
        max: 120,
        def: 52,
        step: 1,
        unit: " уд/м",
        dec: 0,
      },
    ],
  },
  {
    type: "key",
    title: "Лад",
    category: "Время и лад",
    width: 180,
    inputs: [],
    outputs: [{ name: "лад", type: "ctx" }],
    params: [
      { kind: "choice", key: "root", label: "Тоника", options: NOTE_NAMES, def: 2 },
      { kind: "choice", key: "mode", label: "Лад", options: MODES.map((m) => m.name), def: 0 },
    ],
  },
];
