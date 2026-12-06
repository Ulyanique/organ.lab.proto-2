import { DEFAULT_TEMPERAMENT, TEMPERAMENTS } from "../../core/temperament";
import type { NodeSpec } from "../specTypes";

/** Drawbars: 16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1' */
export const FOOTAGES = ["16", "5⅓", "8", "4", "2⅔", "2", "1⅗", "1⅓", "1"] as const;

export interface OrganPreset {
  readonly name: string;
  readonly bars: readonly number[];
}

export const ORGAN_PRESETS: readonly OrganPreset[] = [
  { name: "Бурдон", bars: [8, 2, 6, 3, 0, 1, 0, 0, 0] },
  { name: "Принципал", bars: [4, 0, 8, 6, 3, 4, 0, 2, 1] },
  { name: "Флейта", bars: [2, 0, 8, 3, 0, 2, 0, 0, 0] },
  { name: "Пустая квинта", bars: [8, 7, 4, 0, 0, 0, 0, 0, 0] },
  { name: "Полный", bars: [8, 5, 8, 8, 6, 7, 5, 4, 5] },
  { name: "Язычковый", bars: [6, 0, 8, 7, 6, 7, 6, 5, 4] },
];

const PRESET_NAMES = [...ORGAN_PRESETS.map((p) => p.name), "Своё"];
const CUSTOM_PRESET = ORGAN_PRESETS.length;

export const SOUND_SPECS: readonly NodeSpec[] = [
  {
    type: "organ",
    title: "Орган",
    category: "Звук",
    width: 236,
    inputs: [{ name: "ноты", type: "note", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      {
        kind: "choice",
        key: "preset",
        label: "Регистр",
        options: PRESET_NAMES,
        def: 0,
        apply: (i) => (i < ORGAN_PRESETS.length ? { bars: [...ORGAN_PRESETS[i].bars] } : null),
      },
      {
        kind: "bars",
        key: "bars",
        def: [...ORGAN_PRESETS[0].bars],
        touch: { preset: CUSTOM_PRESET },
      },
      {
        kind: "slider",
        key: "polyphony",
        label: "Голоса органа",
        min: 1,
        max: 24,
        def: 8,
        step: 1,
        dec: 0,
      },
      {
        kind: "choice",
        key: "temperament",
        label: "Строй",
        options: TEMPERAMENTS.map((temperament) => temperament.name),
        // Equal temperament by default: it is what a listener expects when they
        // open the instrument, and the historic tunings are a choice, not a
        // surprise.
        def: TEMPERAMENTS.findIndex((temperament) => temperament.id === DEFAULT_TEMPERAMENT),
      },
      {
        kind: "slider",
        key: "attack",
        label: "Атака",
        min: 0.02,
        max: 4,
        def: 0.8,
        log: true,
        unit: " с",
        dec: 2,
      },
      {
        kind: "slider",
        key: "release",
        label: "Затухание",
        min: 0.1,
        max: 8,
        def: 2.5,
        log: true,
        unit: " с",
        dec: 1,
      },
      {
        kind: "slider",
        key: "tone",
        label: "Тон",
        min: 300,
        max: 9000,
        def: 2200,
        log: true,
        unit: " Гц",
        dec: 0,
      },
      { kind: "slider", key: "ensemble", label: "Ансамбль", min: 0, max: 1, def: 0.5, pct: true },
      {
        kind: "slider",
        key: "tremulant",
        label: "Тремулант",
        min: 0,
        max: 1,
        def: 0.25,
        pct: true,
      },
      { kind: "slider", key: "chiff", label: "Шипение", min: 0, max: 1, def: 0.15, pct: true },
      {
        kind: "slider",
        key: "swell",
        label: "Швеллер",
        min: 0,
        max: 1,
        def: 0.85,
        pct: true,
      },
      {
        kind: "slider",
        key: "wind",
        label: "Мех",
        min: 0,
        max: 1,
        def: 0.35,
        pct: true,
      },
      { kind: "slider", key: "level", label: "Уровень", min: 0, max: 1, def: 0.8, pct: true },
      {
        kind: "choice",
        key: "coupler4",
        label: "Копула 4′",
        options: ["Выкл", "Вкл"],
        def: 0,
      },
      {
        kind: "choice",
        key: "coupler16",
        label: "Копула 16′",
        options: ["Выкл", "Вкл"],
        def: 0,
      },
    ],
  },
  {
    type: "filter",
    title: "Фильтр",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      {
        kind: "slider",
        key: "cutoff",
        label: "Срез",
        min: 80,
        max: 12000,
        def: 2600,
        log: true,
        unit: " Гц",
        dec: 0,
      },
      {
        kind: "slider",
        key: "q",
        label: "Резонанс",
        min: 0.1,
        max: 12,
        def: 0.9,
        unit: "",
        dec: 1,
      },
      { kind: "slider", key: "move", label: "Движение", min: 0, max: 1, def: 0.3, pct: true },
    ],
  },
  {
    type: "delay",
    title: "Эхо",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      {
        kind: "slider",
        key: "time",
        label: "Время",
        min: 0.1,
        max: 2,
        def: 0.9,
        unit: " с",
        dec: 2,
      },
      { kind: "slider", key: "feedback", label: "Повторы", min: 0, max: 0.9, def: 0.45, pct: true },
      { kind: "slider", key: "mix", label: "Смесь", min: 0, max: 1, def: 0.25, pct: true },
    ],
  },
  {
    type: "reverb",
    title: "Реверб",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      {
        kind: "slider",
        key: "decay",
        label: "Время",
        min: 1,
        max: 20,
        def: 10,
        unit: " с",
        dec: 1,
      },
      { kind: "slider", key: "damp", label: "Демпфер", min: 0, max: 1, def: 0.6, pct: true },
      { kind: "slider", key: "mix", label: "Смесь", min: 0, max: 1, def: 0.55, pct: true },
    ],
  },
];
