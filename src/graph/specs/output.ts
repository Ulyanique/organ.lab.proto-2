import type { NodeSpec } from "../specTypes";

export const OUTPUT_SPECS: readonly NodeSpec[] = [
  ...(
    [
      ["spectrum", "Спектр", "spectrum"],
      ["scope", "Осциллограф", "waveform"],
      ["spectrogram", "Спектрограмма", "spectrogram"],
    ] as const
  ).map(([type, title, extra]) => ({
    type,
    title,
    category: "Визуализация",
    width: 220,
    inputs: [{ name: "звук", type: "audio" as const, multi: true }],
    outputs: [{ name: "звук", type: "audio" as const }],
    params:
      type === "spectrogram"
        ? [
            {
              kind: "slider" as const,
              key: "speed",
              label: "Скорость спектрограммы",
              min: 10,
              max: 80,
              step: 5,
              def: 30,
              unit: " пкс/с",
              dec: 0,
            },
          ]
        : [],
    extra,
  })),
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
