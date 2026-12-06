import type { NodeSpec } from "../specTypes";

export const OUTPUT_SPECS: readonly NodeSpec[] = [
  {
    type: "output",
    title: "Выход",
    category: "Вывод",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [],
    params: [
      { kind: "slider", key: "level", label: "Уровень", min: 0, max: 1, def: 0.7, pct: true },
    ],
    extra: "spectrum",
  },
];
