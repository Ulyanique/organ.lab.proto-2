import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CATEGORIES, SPECS, nodeHeight, type NodeType, type Params } from "./graph/spec";
import type { Graph, View } from "./graph/types";
import { PRESETS } from "./graph/presets";
import { addNode, connect, createNode, disconnect, moveNode, patchParams, removeNode, sanitize, type PortRef } from "./graph/store";
import { engine, type Status } from "./audio/engine";
import { Canvas } from "./ui/Canvas";
import { fitView } from "./ui/view";

const STORAGE_KEY = "organum-infinitum:v1";

function loadGraph(): Graph {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const g = sanitize(JSON.parse(raw));
      if (g) return g;
    }
  } catch {
    /* ignore */
  }
  return PRESETS[0].build();
}

function fmtTime(sec: number) {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m % 60)}:${pad(s % 60)}`;
}

const EMPTY_STATUS: Status = { running: false, elapsed: 0, key: "—", chord: "—" };

export default function App() {
  const [graph, setGraph] = useState<Graph>(loadGraph);
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<Status>(EMPTY_STATUS);
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef(graph);
  graphRef.current = graph;

  /* движок следит за графом */
  useEffect(() => {
    engine.setGraph(graph);
  }, [graph]);

  /* автосохранение */
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
      } catch {
        /* ignore */
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [graph]);

  const fit = useCallback((g?: Graph) => {
    const el = containerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setView(fitView((g ?? graphRef.current).nodes, r.width, r.height));
  }, []);

  useLayoutEffect(() => {
    fit();
  }, [fit]);

  /* статус */
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = engine.status();
      s.elapsed = Math.floor(s.elapsed);
      setStatus((p) =>
        p.running === s.running && p.elapsed === s.elapsed && p.key === s.key && p.chord === s.chord ? p : s,
      );
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const toggle = useCallback(async () => {
    if (engine.running) {
      engine.stop();
      setRunning(false);
    } else {
      await engine.start();
      setRunning(true);
    }
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      void toggle();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [toggle]);

  /* операции над графом */
  const onMove = useCallback((id: string, x: number, y: number) => setGraph((g) => moveNode(g, id, x, y)), []);
  const onParams = useCallback((id: string, patch: Params) => setGraph((g) => patchParams(g, id, patch)), []);
  const onRemove = useCallback((id: string) => setGraph((g) => removeNode(g, id)), []);
  const onConnect = useCallback((a: PortRef, b: PortRef) => setGraph((g) => connect(g, a, b)), []);
  const onDisconnect = useCallback((id: string) => setGraph((g) => disconnect(g, id)), []);

  const add = (type: NodeType) => {
    const el = containerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const spec = SPECS[type];
    const jitter = (graphRef.current.nodes.length % 5) * 18;
    const x = (r.width / 2 - view.x) / view.z - spec.width / 2 + jitter;
    const y = (r.height / 2 - view.y) / view.z - nodeHeight(spec) / 2 + jitter;
    setGraph((g) => addNode(g, createNode(type, Math.round(x), Math.round(y))));
  };

  const [preset, setPreset] = useState<number | null>(null);
  const loadPreset = (i: number) => {
    const g = PRESETS[i].build();
    setGraph(g);
    setPreset(i);
    fit(g);
  };

  return (
    <div className="flex h-full flex-col bg-[#08080a] text-[#cfcfd6]">
      {/* верхняя панель */}
      <header className="flex h-12 shrink-0 items-center gap-7 border-b border-[#222228] px-4">
        <div className="flex items-center gap-3">
          <span className="block h-[9px] w-[9px] border border-white" />
          <h1 className="text-[11px] font-medium uppercase tracking-[0.38em] text-white">Organum Infinitum</h1>
        </div>

        <nav className="flex items-center gap-2">
          <span className="mr-1 text-[9px] uppercase tracking-[0.25em] text-[#5d5d66]">Патч</span>
          {PRESETS.map((p, i) => (
            <button
              key={p.name}
              onClick={() => loadPreset(i)}
              className={`border px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] transition-colors ${
                preset === i
                  ? "border-[#d8d8de] text-white"
                  : "border-[#26262c] text-[#80808a] hover:border-[#55555e] hover:text-white"
              }`}
            >
              {p.name}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-5">
          <span className="text-[11px] tabular-nums tracking-[0.1em] text-[#80808a]">{fmtTime(status.elapsed)}</span>
          <button
            onClick={() => void toggle()}
            className="w-[132px] border border-white py-1.5 text-[10px] uppercase tracking-[0.3em] text-white transition-colors hover:bg-white hover:text-black"
          >
            {running ? "■ Стоп" : "▶ Запуск"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* боковая панель */}
        <aside className="flex w-[176px] shrink-0 flex-col justify-between overflow-y-auto border-r border-[#222228] py-3">
          <div>
            {CATEGORIES.map((cat) => (
              <div key={cat} className="mb-4">
                <div className="px-4 pb-1.5 text-[9px] uppercase tracking-[0.28em] text-[#5d5d66]">{cat}</div>
                {Object.values(SPECS)
                  .filter((s) => s.category === cat)
                  .map((s) => (
                    <button
                      key={s.type}
                      onClick={() => add(s.type)}
                      className="group flex w-full items-center justify-between px-4 py-[5px] text-left text-[11px] text-[#9a9aa4] hover:bg-[#121216] hover:text-white"
                    >
                      <span>{s.title}</span>
                      <span className="text-[#44444c] group-hover:text-white">+</span>
                    </button>
                  ))}
              </div>
            ))}
          </div>

          <div className="space-y-3 border-t border-[#222228] px-4 pt-3 text-[10px] leading-[1.55] text-[#6a6a73]">
            <div className="space-y-0.5">
              <div className="flex gap-2"><span className="w-3 text-center text-[#a0a0aa]">◇</span> темп</div>
              <div className="flex gap-2"><span className="w-3 text-center text-[#a0a0aa]">□</span> лад и аккорды</div>
              <div className="flex gap-2"><span className="w-3 text-center text-[#a0a0aa]">●</span> ноты</div>
              <div className="flex gap-2"><span className="w-3 text-center text-[#a0a0aa]">○</span> звук</div>
            </div>
            <p>
              Тяните от порта к порту, чтобы соединить. Потяните занятый вход — связь отсоединится.
            </p>
            <p>Колесо — масштаб. Фон — перемещение. Двойной клик по ползунку — сброс.</p>
            <p className="text-[#8a8a93]">Пробел — запуск / стоп.</p>
          </div>
        </aside>

        {/* холст */}
        <main className="relative min-w-0 flex-1">
          <Canvas
            graph={graph}
            view={view}
            setView={setView}
            containerRef={containerRef}
            onMove={onMove}
            onParams={onParams}
            onRemove={onRemove}
            onConnect={onConnect}
            onDisconnect={onDisconnect}
            onFit={() => fit()}
          />
          {!running && status.elapsed === 0 && (
            <div className="pointer-events-none absolute left-4 top-4 text-[10px] uppercase tracking-[0.25em] text-[#5d5d66]">
              Нажмите «Запуск» или пробел
            </div>
          )}
        </main>
      </div>

      {/* статус */}
      <footer className="flex h-7 shrink-0 items-center gap-6 border-t border-[#222228] px-4 text-[10px] uppercase tracking-[0.18em] text-[#6a6a73]">
        <span className="flex items-center gap-2">
          <span className={`block h-[6px] w-[6px] ${running ? "bg-white" : "border border-[#6a6a73]"}`} />
          {running ? "Играет" : "Пауза"}
        </span>
        <span>
          Лад <span className="normal-case tracking-[0.06em] text-[#cfcfd6]">{status.key}</span>
        </span>
        <span>
          Аккорд <span className="normal-case tracking-[0.06em] text-[#cfcfd6]">{status.chord}</span>
        </span>
        <span className="ml-auto">
          Узлов {graph.nodes.length} · Связей {graph.edges.length}
        </span>
      </footer>
    </div>
  );
}
