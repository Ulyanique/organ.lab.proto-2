import { useRef } from "react";
import { engine } from "../../audio/engine";
import { useFrame } from "../hooks/useFrame";

const MIN_HZ = 30;
const MAX_HZ = 9000;

/**
 * Log-frequency spectrum of the master output.
 *
 * Sized for the device pixel ratio on resize, and drawn on the shared frame
 * loop so it costs one path per frame.
 */
export function Spectrum({ height }: { height: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  useFrame(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const heightPx = canvas.clientHeight;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(heightPx * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, heightPx);
    ctx.fillStyle = "#26262c";
    ctx.fillRect(0, heightPx - 1, width, 1);

    const analyser = engine.getAnalyser();
    if (!analyser || !engine.running || !engine.context) return;

    const bins = analyser.frequencyBinCount;
    let buffer = bufferRef.current;
    if (!buffer || buffer.length !== bins) {
      buffer = new Uint8Array(new ArrayBuffer(bins));
      bufferRef.current = buffer;
    }
    analyser.getByteFrequencyData(buffer);

    const nyquist = engine.context.sampleRate / 2;
    ctx.beginPath();
    ctx.moveTo(0, heightPx);
    for (let x = 0; x <= width; x += 2) {
      const hz = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, x / width);
      const bin = Math.min(bins - 1, Math.floor((hz / nyquist) * bins));
      const level = buffer[bin] / 255;
      ctx.lineTo(x, heightPx - 1 - Math.pow(level, 1.6) * (heightPx - 3));
    }
    ctx.lineTo(width, heightPx);
    ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.strokeStyle = "#d8d8de";
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  return <canvas ref={canvasRef} className="block w-full" style={{ height }} aria-hidden="true" />;
}
