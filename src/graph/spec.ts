export type PortType = "clock" | "ctx" | "note" | "audio";

export interface PortSpec {
  name: string;
  type: PortType;
  multi?: boolean;
}

export type ParamValue = number | number[];
export type Params = Record<string, ParamValue>;

export interface SliderSpec {
  kind: "slider";
  key: string;
  label: string;
  min: number;
  max: number;
  def: number;
  step?: number;
  log?: boolean;
  unit?: string;
  dec?: number;
  pct?: boolean;
}

export interface ChoiceSpec {
  kind: "choice";
  key: string;
  label: string;
  options: string[];
  def: number;
  /** Дополнительные параметры, которые выставляются при выборе варианта */
  apply?: (index: number) => Params | null;
}

export interface BarsSpec {
  kind: "bars";
  key: string;
  def: number[];
  /** Параметры, которые выставляются при ручной правке */
  touch?: Params;
}

export type ParamSpec = SliderSpec | ChoiceSpec | BarsSpec;

export type NodeType =
  | "clock"
  | "key"
  | "harmony"
  | "melody"
  | "pedal"
  | "chorale"
  | "organ"
  | "filter"
  | "delay"
  | "reverb"
  | "output";

export interface NodeSpec {
  type: NodeType;
  title: string;
  category: string;
  width: number;
  inputs: PortSpec[];
  outputs: PortSpec[];
  params: ParamSpec[];
  extra?: "spectrum";
}

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export const MODES: { name: string; intervals: number[] }[] = [
  { name: "Фригийский", intervals: [0, 1, 3, 5, 7, 8, 10] },
  { name: "Эолийский", intervals: [0, 2, 3, 5, 7, 8, 10] },
  { name: "Дорийский", intervals: [0, 2, 3, 5, 7, 9, 10] },
  { name: "Гарм. минор", intervals: [0, 2, 3, 5, 7, 8, 11] },
  { name: "Фриг. доминант.", intervals: [0, 1, 4, 5, 7, 8, 10] },
  { name: "Локрийский", intervals: [0, 1, 3, 5, 6, 8, 10] },
  { name: "Двойной гарм.", intervals: [0, 1, 4, 5, 7, 8, 11] },
  { name: "Венгерский", intervals: [0, 2, 3, 6, 7, 8, 11] },
];

/** Футажи: 16', 5⅓', 8', 4', 2⅔', 2', 1⅗', 1⅓', 1' */
export const FOOTAGES = ["16", "5⅓", "8", "4", "2⅔", "2", "1⅗", "1⅓", "1"];

export const ORGAN_PRESETS: { name: string; bars: number[] }[] = [
  { name: "Бурдон", bars: [8, 2, 6, 3, 0, 1, 0, 0, 0] },
  { name: "Принципал", bars: [4, 0, 8, 6, 3, 4, 0, 2, 1] },
  { name: "Флейта", bars: [2, 0, 8, 3, 0, 2, 0, 0, 0] },
  { name: "Пустая квинта", bars: [8, 7, 4, 0, 0, 0, 0, 0, 0] },
  { name: "Полный", bars: [8, 5, 8, 8, 6, 7, 5, 4, 5] },
  { name: "Язычковый", bars: [6, 0, 8, 7, 6, 7, 6, 5, 4] },
];

const PRESET_NAMES = [...ORGAN_PRESETS.map((p) => p.name), "Своё"];
const CUSTOM_PRESET = ORGAN_PRESETS.length;

const IN_CLOCK: PortSpec = { name: "темп", type: "clock" };
const IN_CTX: PortSpec = { name: "лад", type: "ctx" };

export const SPECS: Record<NodeType, NodeSpec> = {
  clock: {
    type: "clock",
    title: "Темп",
    category: "Время и лад",
    width: 180,
    inputs: [],
    outputs: [{ name: "темп", type: "clock" }],
    params: [{ kind: "slider", key: "bpm", label: "Темп", min: 24, max: 120, def: 52, step: 1, unit: " уд/м", dec: 0 }],
  },
  key: {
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
  harmony: {
    type: "harmony",
    title: "Гармония",
    category: "Генераторы",
    width: 200,
    inputs: [IN_CLOCK, IN_CTX],
    outputs: [{ name: "лад", type: "ctx" }],
    params: [
      { kind: "slider", key: "length", label: "Длина", min: 4, max: 24, def: 8, step: 1, unit: " уд", dec: 0 },
      { kind: "slider", key: "wander", label: "Блуждание", min: 0, max: 1, def: 0.55, pct: true },
      { kind: "slider", key: "tension", label: "Напряжение", min: 0, max: 1, def: 0.35, pct: true },
      { kind: "slider", key: "open", label: "Пустые квинты", min: 0, max: 1, def: 0.3, pct: true },
    ],
  },
  melody: {
    type: "melody",
    title: "Мелодия",
    category: "Генераторы",
    width: 200,
    inputs: [IN_CLOCK, IN_CTX],
    outputs: [{ name: "ноты", type: "note" }],
    params: [
      { kind: "slider", key: "density", label: "Плотность", min: 0, max: 1, def: 0.3, pct: true },
      { kind: "slider", key: "octave", label: "Регистр", min: 2, max: 6, def: 4, step: 1, unit: " окт", dec: 0 },
      { kind: "slider", key: "range", label: "Диапазон", min: 4, max: 16, def: 9, step: 1, unit: " ст", dec: 0 },
      { kind: "slider", key: "rest", label: "Пауза", min: 0, max: 1, def: 0.5, pct: true },
      { kind: "slider", key: "memory", label: "Память", min: 0, max: 1, def: 0.6, pct: true },
      { kind: "slider", key: "evolve", label: "Эволюция", min: 0, max: 1, def: 0.5, pct: true },
    ],
  },
  pedal: {
    type: "pedal",
    title: "Педаль",
    category: "Генераторы",
    width: 200,
    inputs: [IN_CLOCK, IN_CTX],
    outputs: [{ name: "ноты", type: "note" }],
    params: [
      { kind: "choice", key: "mode", label: "Режим", options: ["Бас", "Тоника", "Пульс"], def: 0 },
      { kind: "slider", key: "octave", label: "Октава", min: 1, max: 3, def: 2, step: 1, unit: "", dec: 0 },
      { kind: "choice", key: "fifth", label: "Квинта", options: ["нет", "да"], def: 1 },
    ],
  },
  chorale: {
    type: "chorale",
    title: "Хорал",
    category: "Генераторы",
    width: 200,
    inputs: [IN_CLOCK, IN_CTX],
    outputs: [{ name: "ноты", type: "note" }],
    params: [
      { kind: "slider", key: "octave", label: "Регистр", min: 2, max: 5, def: 3, step: 1, unit: " окт", dec: 0 },
      { kind: "slider", key: "voices", label: "Голоса", min: 3, max: 4, def: 3, step: 1, unit: "", dec: 0 },
      { kind: "slider", key: "stagger", label: "Вступление", min: 0, max: 1, def: 0.6, pct: true },
    ],
  },
  organ: {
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
      { kind: "bars", key: "bars", def: [...ORGAN_PRESETS[0].bars], touch: { preset: CUSTOM_PRESET } },
      { kind: "slider", key: "attack", label: "Атака", min: 0.02, max: 4, def: 0.8, log: true, unit: " с", dec: 2 },
      { kind: "slider", key: "release", label: "Затухание", min: 0.1, max: 8, def: 2.5, log: true, unit: " с", dec: 1 },
      { kind: "slider", key: "tone", label: "Тон", min: 300, max: 9000, def: 2200, log: true, unit: " Гц", dec: 0 },
      { kind: "slider", key: "ensemble", label: "Ансамбль", min: 0, max: 1, def: 0.5, pct: true },
      { kind: "slider", key: "tremulant", label: "Тремулант", min: 0, max: 1, def: 0.25, pct: true },
      { kind: "slider", key: "chiff", label: "Шипение", min: 0, max: 1, def: 0.15, pct: true },
      { kind: "slider", key: "level", label: "Уровень", min: 0, max: 1, def: 0.8, pct: true },
    ],
  },
  filter: {
    type: "filter",
    title: "Фильтр",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      { kind: "slider", key: "cutoff", label: "Срез", min: 80, max: 12000, def: 2600, log: true, unit: " Гц", dec: 0 },
      { kind: "slider", key: "q", label: "Резонанс", min: 0.1, max: 12, def: 0.9, unit: "", dec: 1 },
      { kind: "slider", key: "move", label: "Движение", min: 0, max: 1, def: 0.3, pct: true },
    ],
  },
  delay: {
    type: "delay",
    title: "Эхо",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      { kind: "slider", key: "time", label: "Время", min: 0.1, max: 2, def: 0.9, unit: " с", dec: 2 },
      { kind: "slider", key: "feedback", label: "Повторы", min: 0, max: 0.9, def: 0.45, pct: true },
      { kind: "slider", key: "mix", label: "Смесь", min: 0, max: 1, def: 0.25, pct: true },
    ],
  },
  reverb: {
    type: "reverb",
    title: "Реверб",
    category: "Звук",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [{ name: "звук", type: "audio" }],
    params: [
      { kind: "slider", key: "decay", label: "Время", min: 1, max: 20, def: 10, unit: " с", dec: 1 },
      { kind: "slider", key: "damp", label: "Демпфер", min: 0, max: 1, def: 0.6, pct: true },
      { kind: "slider", key: "mix", label: "Смесь", min: 0, max: 1, def: 0.55, pct: true },
    ],
  },
  output: {
    type: "output",
    title: "Выход",
    category: "Вывод",
    width: 184,
    inputs: [{ name: "звук", type: "audio", multi: true }],
    outputs: [],
    params: [{ kind: "slider", key: "level", label: "Уровень", min: 0, max: 1, def: 0.7, pct: true }],
    extra: "spectrum",
  },
};

export const CATEGORIES = ["Время и лад", "Генераторы", "Звук", "Вывод"];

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
  let h = HEADER_H + portsHeight(spec) + 12;
  for (const p of spec.params) {
    h += p.kind === "slider" ? SLIDER_H : p.kind === "choice" ? CHOICE_H : BARS_H;
  }
  if (spec.extra === "spectrum") h += SPECTRUM_H + 6;
  return h;
}

export function portY(index: number): number {
  return HEADER_H + PORT_PAD + index * ROW_H + ROW_H / 2;
}

export function defaultParams(type: NodeType): Params {
  const out: Params = {};
  for (const p of SPECS[type].params) {
    out[p.key] = p.kind === "bars" ? [...p.def] : p.def;
  }
  return out;
}
