import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { engine } from "../../audio/engine";
import { useFrame } from "../hooks/useFrame";

type VisualMode = "spectrum" | "waveform" | "spectrogram";
const MIN_HZ = 30;
const MAX_HZ = 9000;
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
}: {
  nodeId: string;
  mode: VisualMode;
  height: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const lastFrame = useRef(0);

  useFrame(() => {
    const now = performance.now();
    if (now - lastFrame.current < 1000 / 30) return;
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
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const analyser = engine.getAnalyser(nodeId);
    if (!analyser || !engine.running || !engine.context) {
      ctx.fillStyle = "#101016";
      ctx.fillRect(0, 0, width, heightPx);
      ctx.fillStyle = "#777780";
      ctx.font = "10px sans-serif";
      ctx.fillText("Ожидание сигнала", 6, Math.min(18, heightPx - 4));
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

    if (mode === "spectrogram") {
      // Scroll history left in device pixels before drawing a new logarithmic column.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(canvas, -Math.max(1, Math.round(dpr)), 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const nyquist = engine.context.sampleRate / 2;
      for (let y = 0; y < heightPx; y++) {
        const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, 1 - y / heightPx);
        const bin = Math.min(buffer.length - 1, Math.floor((hz / nyquist) * buffer.length));
        const intensity = buffer[bin] / 255;
        ctx.fillStyle = `rgb(${Math.round(intensity * 240)},${Math.round(intensity * intensity * 160)},${Math.round(20 + intensity * 100)})`;
        ctx.fillRect(width - 1, y, 1, 1);
      }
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
    <canvas
      ref={canvasRef}
      data-visualization={mode}
      data-visual-node={nodeId}
      className="block w-full"
      style={{ height }}
      aria-label={`${LABELS[mode]}: визуализация аудиосигнала`}
    />
  );
}

/** Inline view plus an accessible large view, without changing graph geometry. */
export function Spectrum({
  nodeId,
  mode,
  height,
}: {
  nodeId: string;
  mode: VisualMode;
  height: number;
}) {
  const [expanded, setExpanded] = useState(false);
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
      <VisualCanvas nodeId={nodeId} mode={mode} height={height} />
      <button
        type="button"
        aria-label={`Развернуть: ${LABELS[mode]}`}
        title="Развернуть визуализацию"
        className="absolute right-1 top-1 bg-[#181820]/90 px-1 text-xs text-white hover:bg-[#55555e]"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setExpanded(true);
        }}
      >
        ⛶
      </button>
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
                  onClick={() => setExpanded(false)}
                  className="border border-[#55555e] px-3 py-1 hover:bg-white hover:text-black"
                >
                  Закрыть
                </button>
              </div>
              <VisualCanvas nodeId={nodeId} mode={mode} height={320} />
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}
