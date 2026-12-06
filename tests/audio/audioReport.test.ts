import { describe, expect, it, vi } from "vitest";
import {
  captureAudioReport,
  environmentLabels,
  formatAudioReport,
  type ReportSnapshot,
} from "../../src/audio/audioReport";

const snapshot: ReportSnapshot = {
  version: "1.2.3",
  browser: "Chrome 141",
  os: "Windows",
  running: true,
  contextState: "running",
  sampleRate: 48000,
  baseLatency: 0.01,
  outputLatency: 0.02,
  voices: 5,
  schedulerDelayMs: 125,
  schedulerWarning: true,
  levels: { gain: 1, input: 0.12345, output: 0.25 },
};

describe("audio report", () => {
  it("summarizes browser and OS without retaining the full user agent", () => {
    expect(
      environmentLabels("Mozilla/5.0 (Windows NT 10.0; SECRET) Chrome/141.0.1.2 Safari/537.36"),
    ).toEqual({ browser: "Chrome 141", os: "Windows" });
    expect(
      environmentLabels(
        "Mozilla/5.0 (Linux; Android 14) Chrome/140.0.0.0 Mobile Safari/537.36 EdgA/140.0.0.0",
      ),
    ).toEqual({ browser: "Edge 140", os: "Android" });
    expect(environmentLabels("something private")).toEqual({
      browser: "неизвестно",
      os: "неизвестно",
    });
  });

  it("formats whitelisted fields, clearly marking instantaneous and indirect readings", () => {
    const report = formatAudioReport({ ...snapshot, extra: "PRIVATE-PATCH" } as ReportSnapshot);
    expect(report).toContain("Частота: 48000 Гц");
    expect(report).toContain("base 10.0 мс; output 20.0 мс");
    expect(report).toContain("вход 0.1235; выход 0.2500");
    expect(report).toContain("максимум за 5 с: 125 мс");
    expect(report).toContain("не является загрузкой CPU");
    expect(report).not.toContain("PRIVATE-PATCH");
  });

  it("creates a stopped report without reading an analyser or creating a context", () => {
    const diagnostics = vi.fn();
    const report = captureAudioReport(
      {
        running: false,
        context: null,
        status: () => ({
          running: false,
          elapsed: 0,
          key: "—",
          chord: "—",
          voices: 0,
          schedulerDelayMs: null,
          schedulerWarning: false,
        }),
        outputDiagnostics: diagnostics,
      },
      "SECRET",
      "1.0",
    );
    expect(diagnostics).not.toHaveBeenCalled();
    expect(report).toContain("AudioContext: не создан");
    expect(report).toContain("Уровни: не измерены");
    expect(report).not.toContain("SECRET");
  });

  it("still produces a report if the analyser fails", () => {
    const report = captureAudioReport(
      {
        running: true,
        context: null,
        status: () => ({
          running: true,
          elapsed: 0,
          key: "—",
          chord: "—",
          voices: 2,
          schedulerDelayMs: 10,
          schedulerWarning: false,
        }),
        outputDiagnostics: () => {
          throw new Error("closed");
        },
      },
      "",
      "1.0",
    );
    expect(report).toContain("Уровни: не измерены");
    expect(report).toContain("Активные голоса (приблизительно): 2");
  });
});
