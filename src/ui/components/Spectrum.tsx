import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { SPECS } from "../../graph/spec";
import { Slider } from "./controls";
import { VisualCanvas } from "./VisualCanvas";
import { LABELS, type HistoryBuffer, type VisualMode } from "./visualTypes";

function stopTransportSpace(event: ReactKeyboardEvent<HTMLButtonElement>) {
  if (event.key === " ") event.stopPropagation();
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
