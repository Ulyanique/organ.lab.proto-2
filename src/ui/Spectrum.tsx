import { useRef } from "react";
import { engine } from "../audio/engine";
import { useFrame } from "./ticker";

export function Spectrum({ height }: { height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const buf = useRef<Uint8Array<ArrayBuffer> | null>(null);

  useFrame(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#26262c";
    g.fillRect(0, h - 1, w, 1);

    const an = engine.getAnalyser();
    if (!an || !engine.running || !engine.ctx) return;
    const n = an.frequencyBinCount;
    if (!buf.current || buf.current.length !== n) buf.current = new Uint8Array(new ArrayBuffer(n));
    an.getByteFrequencyData(buf.current);
    const nyq = engine.ctx.sampleRate / 2;
    const fMin = 30;
    const fMax = 9000;

    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 2) {
      const f = fMin * Math.pow(fMax / fMin, x / w);
      const bin = Math.min(n - 1, Math.floor((f / nyq) * n));
      const v = buf.current[bin] / 255;
      g.lineTo(x, h - 1 - Math.pow(v, 1.6) * (h - 3));
    }
    g.lineTo(w, h);
    g.closePath();
    g.fillStyle = "rgba(255,255,255,0.07)";
    g.fill();
    g.strokeStyle = "#d8d8de";
    g.lineWidth = 1;
    g.stroke();
  });

  return <canvas ref={ref} className="block w-full" style={{ height }} />;
}
