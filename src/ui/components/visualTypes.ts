export type VisualMode = "spectrum" | "waveform" | "spectrogram";
export interface HistoryBuffer {
  canvas: HTMLCanvasElement;
  dpr: number;
}

export const LABELS: Record<VisualMode, string> = {
  spectrum: "Спектр",
  waveform: "Осциллограф",
  spectrogram: "Спектрограмма",
};
