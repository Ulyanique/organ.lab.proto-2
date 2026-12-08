import {
  useEffect,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { engine } from "../../audio/engine";
import { useFrame } from "../hooks/useFrame";
import { SPECS } from "../../graph/spec";
import { Slider } from "./controls";

type VisualMode = "spectrum" | "waveform" | "spectrogram";
const MIN_HZ = 30;
const MAX_HZ = 9000;

function stopTransportSpace(event: ReactKeyboardEvent<HTMLButtonElement>) {
  if (event.key === " ") event.stopPropagation();
}
interface HistoryBuffer {
  canvas: HTMLCanvasElement;
  dpr: number;
}

const LABELS: Record<VisualMode, string> = {
  spectrum: "Спектр",
  waveform: "Осциллограф",
  spectrogram: "Спектрограмма",
};

/** A node-specific view; the audio graph owns the analyser, never the UI. */
function VisualCanvas({
  nodeId,
  mode,
  height,
  speed,
  connected,
  paused,
  historyRef,
  clearVersion,
}: {
  nodeId: string;
  mode: VisualMode;
  height: number;
  speed: number;
  connected: boolean;
  paused: boolean;
  historyRef: RefObject<HistoryBuffer | null>;
  clearVersion: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const lastFrame = useRef(0);
  const scrollRemainder = useRef(0);
  const pausedPainted = useRef(false);
  const timeLabel = useRef<HTMLSpanElement>(null);
  const safeSpeed = Number.isFinite(speed) ? Math.max(10, Math.min(80, speed)) : 30;
  useEffect(() => {
    // Do not count the time spent paused, or interpolate through a speed change.
    scrollRemainder.current = 0;
    lastFrame.current = 0;
    pausedPainted.current = false;
  }, [safeSpeed, paused, clearVersion]);

  useFrame(() => {
    const now = performance.now();
    if (now - lastFrame.current < 1000 / 30) return;
    const elapsed = lastFrame.current ? Math.min((now - lastFrame.current) / 1000, 0.25) : 0;
    lastFrame.current = now;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = canvas.clientWidth;
    const heightPx = canvas.clientHeight;
    if (width <= 0 || heightPx <= 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(heightPx * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      pausedPainted.current = false;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const analyser = engine.getAnalyser(nodeId);
    if (timeLabel.current) {
      timeLabel.current.textContent =
        mode === "waveform" && analyser && engine.context
          ? `${((analyser.fftSize / engine.context.sampleRate) * 1000).toFixed(0)} мс`
          : mode === "spectrogram"
            ? `−${(width / safeSpeed).toFixed(1)} с`
            : "";
    }
    let history: HTMLCanvasElement | null = null;
    let historyCtx: CanvasRenderingContext2D | null = null;
    if (mode === "spectrogram") {
      const previous = historyRef.current;
      if (
        !previous ||
        previous.canvas.width !== targetW ||
        previous.canvas.height !== targetH ||
        previous.dpr !== dpr
      ) {
        const next = document.createElement("canvas");
        next.width = targetW;
        next.height = targetH;
        const nextCtx = next.getContext("2d");
        if (previous && nextCtx && previous.canvas.width && previous.canvas.height) {
          // Right-align the most recent data; preserve horizontal time scale,
          // and only stretch vertically to fit the new frequency axis.
          const previousWidth = (previous.canvas.width * dpr) / previous.dpr;
          nextCtx.drawImage(previous.canvas, targetW - previousWidth, 0, previousWidth, targetH);
        }
        historyRef.current = { canvas: next, dpr };
      }
      history = historyRef.current?.canvas ?? null;
      historyCtx = history?.getContext("2d") ?? null;
      if (paused && history) {
        if (pausedPainted.current) return;
        pausedPainted.current = true;
        ctx.fillStyle = "#101016";
        ctx.fillRect(0, 0, width, heightPx);
        ctx.drawImage(history, 0, 0, width, heightPx);
        return;
      }
    }
    if (!connected || !analyser || !engine.running || !engine.context) {
      ctx.fillStyle = "#101016";
      ctx.fillRect(0, 0, width, heightPx);
      ctx.fillStyle = "#777780";
      ctx.font = "10px sans-serif";
      ctx.fillText(
        connected ? "Запустите звук" : "Подключите звук ко входу",
        6,
        Math.min(18, heightPx - 4),
      );
      return;
    }
    const length = mode === "waveform" ? analyser.fftSize : analyser.frequencyBinCount;
    let buffer = bufferRef.current;
    if (!buffer || buffer.length !== length) {
      buffer = new Uint8Array(new ArrayBuffer(length));
      bufferRef.current = buffer;
    }
    if (mode === "waveform") analyser.getByteTimeDomainData(buffer);
    else analyser.getByteFrequencyData(buffer);

    if (mode === "spectrogram" && history && historyCtx) {
      // Shift the shared backing canvas, not the view: history survives opening
      // and closing the large display without sampling or drawing twice.
      scrollRemainder.current += elapsed * safeSpeed * dpr;
      const shift = Math.min(history.width, Math.floor(scrollRemainder.current));
      if (shift >= 1) {
        scrollRemainder.current -= shift;
        historyCtx.setTransform(1, 0, 0, 1, 0, 0);
        historyCtx.drawImage(history, -shift, 0);
        historyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const nyquist = engine.context.sampleRate / 2;
        for (let y = 0; y < heightPx; y++) {
          const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, 1 - y / heightPx);
          const bin = Math.min(buffer.length - 1, Math.floor((hz / nyquist) * buffer.length));
          const intensity = buffer[bin] / 255;
          historyCtx.fillStyle = `rgb(${Math.round(intensity * 240)},${Math.round(intensity * intensity * 160)},${Math.round(20 + intensity * 100)})`;
          historyCtx.fillRect(width - shift / dpr, y, shift / dpr + 0.5 / dpr, 1);
        }
      }
      ctx.fillStyle = "#101016";
      ctx.fillRect(0, 0, width, heightPx);
      ctx.drawImage(history, 0, 0, width, heightPx);
      return;
    }

    ctx.fillStyle = "#101016";
    ctx.fillRect(0, 0, width, heightPx);
    ctx.strokeStyle = "#575761";
    ctx.beginPath();
    ctx.moveTo(0, mode === "waveform" ? heightPx / 2 : heightPx - 1);
    ctx.lineTo(width, mode === "waveform" ? heightPx / 2 : heightPx - 1);
    ctx.stroke();
    ctx.beginPath();
    const nyquist = engine.context.sampleRate / 2;
    for (let x = 0; x <= width; x += 2) {
      let y: number;
      if (mode === "waveform") {
        const index = Math.min(buffer.length - 1, Math.floor((x / width) * buffer.length));
        y = (buffer[index] / 255) * heightPx;
      } else {
        const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x / width);
        const bin = Math.min(buffer.length - 1, Math.floor((hz / nyquist) * buffer.length));
        y = heightPx - 1 - (buffer[bin] / 255) * (heightPx - 3);
      }
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = "#e6e6ef";
    ctx.lineWidth = 1.25;
    ctx.stroke();
  });

  return (
    <div className="relative" style={{ height }}>
      <canvas
        ref={canvasRef}
        data-visualization={mode}
        data-visual-node={nodeId}
        className="block w-full"
        style={{ height }}
        aria-label={`${LABELS[mode]}: визуализация аудиосигнала`}
      />
      {!connected && (
        <span className="pointer-events-none absolute left-1 top-1 bg-[#101016] text-[9px] text-[#ccc]">
          Подключите звук ко входу
        </span>
      )}
      <div
        aria-label="Шкала визуализации"
        className="pointer-events-none absolute inset-0 select-none text-[9px] leading-none text-[#b8b8c2]"
      >
        {mode === "spectrum" && (
          <>
            <span className="absolute bottom-0 left-1">30 Гц</span>
            <span className="absolute bottom-0" style={{ left: "61%" }}>
              1 кГц
            </span>
            <span className="absolute bottom-0 right-1">9 кГц</span>
          </>
        )}
        {mode === "spectrogram" && (
          <>
            <span className="absolute left-1 top-0">9 кГц</span>
            <span className="absolute left-1" style={{ top: "39%" }}>
              1 кГц
            </span>
            <span className="absolute bottom-3 left-1">30 Гц</span>
            <span ref={timeLabel} className="absolute bottom-0 left-1" />
            <span className="absolute bottom-0 right-1">{paused ? "пауза" : "сейчас"}</span>
          </>
        )}
        {mode === "waveform" && (
          <>
            <span className="absolute bottom-0 left-1">0 мс</span>
            <span ref={timeLabel} className="absolute bottom-0 right-1" />
          </>
        )}
      </div>
    </div>
  );
}

/** Inline view plus an accessible large view, without changing graph geometry. */
export function Spectrum({
  nodeId,
  mode,
  height,
  speed,
  connected,
  onSpeedChange,
}: {
  nodeId: string;
  mode: VisualMode;
  height: number;
  speed: number;
  connected: boolean;
  onSpeedChange: (speed: number, group?: symbol) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);
  const [clearVersion, setClearVersion] = useState(0);
  const historyRef = useRef<HistoryBuffer | null>(null);
  useEffect(() => {
    // Old columns use a different horizontal time scale.
    historyRef.current = null;
  }, [speed]);
  const clearHistory = () => {
    historyRef.current = null;
    setClearVersion((version) => version + 1);
  };
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [expanded]);
  return (
    <div className="relative min-w-0" style={{ height }}>
      {!expanded && (
        <VisualCanvas
          nodeId={nodeId}
          mode={mode}
          height={height}
          speed={speed}
          connected={connected}
          paused={paused}
          historyRef={historyRef}
          clearVersion={clearVersion}
        />
      )}
      {!expanded && (
        <div
          className="absolute right-1 top-1 flex gap-1"
          onPointerDown={(event) => event.stopPropagation()}
        >
          {mode === "spectrogram" && (
            <>
              <button
                type="button"
                onKeyDown={stopTransportSpace}
                aria-label="Пауза спектрограммы"
                aria-pressed={paused}
                title={paused ? "Продолжить" : "Пауза"}
                className="bg-[#181820]/90 px-1 text-xs text-white hover:bg-[#55555e]"
                onClick={() => setPaused((value) => !value)}
              >
                {paused ? "▶" : "Ⅱ"}
              </button>
              <button
                type="button"
                onKeyDown={stopTransportSpace}
                aria-label="Очистить спектрограмму"
                title="Очистить историю"
                className="bg-[#181820]/90 px-1 text-xs text-white hover:bg-[#55555e]"
                onClick={clearHistory}
              >
                ×
              </button>
            </>
          )}
          <button
            type="button"
            onKeyDown={stopTransportSpace}
            aria-label={`Развернуть: ${LABELS[mode]}`}
            title="Развернуть визуализацию"
            className="bg-[#181820]/90 px-1 text-xs text-white hover:bg-[#55555e]"
            onClick={(event) => {
              event.stopPropagation();
              setExpanded(true);
            }}
          >
            ⛶
          </button>
        </div>
      )}
      {expanded &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-label={LABELS[mode]}
              className="w-full max-w-4xl border border-[#4c4c59] bg-[#0d0d10] p-4 shadow-xl"
            >
              <div className="mb-3 flex items-center justify-between gap-4 text-sm text-[#e6e6ea]">
                <h2>{LABELS[mode]}</h2>
                <button
                  ref={closeRef}
                  type="button"
                  onKeyDown={stopTransportSpace}
                  onClick={() => setExpanded(false)}
                  className="border border-[#55555e] px-3 py-1 hover:bg-white hover:text-black"
                >
                  Закрыть
                </button>
              </div>
              {mode === "spectrogram" && (
                <div className="mb-3 flex gap-2">
                  <button
                    type="button"
                    onKeyDown={stopTransportSpace}
                    aria-label="Пауза спектрограммы"
                    aria-pressed={paused}
                    onClick={() => setPaused((value) => !value)}
                    className="border border-[#55555e] px-3 py-1 text-xs hover:bg-white hover:text-black"
                  >
                    {paused ? "Продолжить" : "Пауза"}
                  </button>
                  <button
                    type="button"
                    onKeyDown={stopTransportSpace}
                    onClick={clearHistory}
                    aria-label="Очистить спектрограмму"
                    className="border border-[#55555e] px-3 py-1 text-xs hover:bg-white hover:text-black"
                  >
                    Очистить
                  </button>
                </div>
              )}
              {mode === "spectrogram" && SPECS.spectrogram.params[0]?.kind === "slider" && (
                <div className="mb-3 max-w-xs">
                  <Slider
                    spec={SPECS.spectrogram.params[0]}
                    value={speed}
                    onChange={onSpeedChange}
                  />
                </div>
              )}
              <VisualCanvas
                nodeId={nodeId}
                mode={mode}
                height={320}
                speed={speed}
                connected={connected}
                paused={paused}
                historyRef={historyRef}
                clearVersion={clearVersion}
              />
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}
