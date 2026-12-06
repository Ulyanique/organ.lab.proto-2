import type { EngineStatus } from "./types";

export interface ReportSnapshot {
  version: string;
  browser: string;
  os: string;
  running: boolean;
  contextState: string | null;
  sampleRate: number | null;
  baseLatency: number | null;
  outputLatency: number | null;
  voices: number;
  schedulerDelayMs: number | null;
  schedulerWarning: boolean;
  levels: { gain: number; input: number; output: number } | null;
}

/** Coarse browser/OS labels only: no raw user agent or device identifiers. */
export function environmentLabels(userAgent: string): { browser: string; os: string } {
  const brands: readonly [string, RegExp][] = [
    ["Edge", /(?:Edg|EdgiOS|EdgA)\/(\d+)/],
    ["Opera", /(?:OPR|OPT)\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari/],
  ];
  const found = brands
    .map(([name, pattern]) => ({ name, match: pattern.exec(userAgent) }))
    .find((item) => item.match);
  const browser = found?.match ? `${found.name} ${found.match[1]}` : "неизвестно";
  const os = /Android/i.test(userAgent)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(userAgent)
      ? "iOS"
      : /Windows/i.test(userAgent)
        ? "Windows"
        : /Macintosh|Mac OS X/i.test(userAgent)
          ? "macOS"
          : /Linux/i.test(userAgent)
            ? "Linux"
            : "неизвестно";
  return { browser, os };
}

function milliseconds(value: number | null): string {
  return value !== null && Number.isFinite(value) && value >= 0
    ? `${(value * 1000).toFixed(1)} мс`
    : "недоступно";
}

/** Format only the explicitly allowed fields; never serialise the input object. */
export function formatAudioReport(data: ReportSnapshot): string {
  const level = (value: number) => (Number.isFinite(value) ? value.toFixed(4) : "недоступно");
  return [
    `Organum Infinitum ${data.version} — отчёт о звуке`,
    `Браузер: ${data.browser}; ОС: ${data.os}`,
    `Воспроизведение: ${data.running ? "включено" : "остановлено"}`,
    `AudioContext: ${data.contextState ?? "не создан"}`,
    `Частота: ${data.sampleRate !== null && Number.isFinite(data.sampleRate) ? `${data.sampleRate} Гц` : "недоступно"}`,
    `Задержка AudioContext: base ${milliseconds(data.baseLatency)}; output ${milliseconds(data.outputLatency)}`,
    `Активные голоса (приблизительно): ${data.voices}`,
    `Планировщик, максимум за 5 с: ${data.schedulerDelayMs === null ? "нет данных" : `${data.schedulerDelayMs} мс`}`,
    `Повторные задержки планировщика: ${data.schedulerWarning ? "да" : "нет"}`,
    data.levels
      ? `Уровни в момент снимка: усиление ${level(data.levels.gain)}; вход ${level(data.levels.input)}; выход ${level(data.levels.output)}`
      : "Уровни: не измерены",
    "Уровни — моментальный снимок; задержка планировщика не является загрузкой CPU или измерением аудиопотока.",
    "Патч, настройки узлов, адрес страницы и история не включены. Автоматическая отправка отсутствует.",
  ].join("\n");
}

/** Narrow contract avoids passing graph, storage, or clipboard contents to reporting. */
export interface ReportEngine {
  readonly running: boolean;
  readonly context: AudioContext | null;
  status(): EngineStatus;
  outputDiagnostics(): { gain: number; input: number; output: number } | null;
}

export function captureAudioReport(
  engine: ReportEngine,
  userAgent: string,
  version: string,
): string {
  const ctx = engine.context;
  const status = engine.status();
  let levels: ReportSnapshot["levels"] = null;
  if (engine.running) {
    try {
      levels = engine.outputDiagnostics();
    } catch {
      // A closed or unsupported analyser should not prevent inspecting the report.
    }
  }
  return formatAudioReport({
    version,
    ...environmentLabels(userAgent),
    running: engine.running,
    contextState: ctx?.state ?? null,
    sampleRate: ctx?.sampleRate ?? null,
    baseLatency: ctx?.baseLatency ?? null,
    outputLatency: ctx?.outputLatency ?? null,
    voices: status.voices,
    schedulerDelayMs: status.schedulerDelayMs,
    schedulerWarning: status.schedulerWarning,
    levels,
  });
}
