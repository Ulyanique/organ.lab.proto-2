import { useEffect, useState } from "react";
import type { EngineStatus } from "../../audio/types";

export const EMPTY_STATUS: EngineStatus = {
  running: false,
  elapsed: 0,
  key: "—",
  chord: "—",
  voices: 0,
  schedulerDelayMs: null,
  schedulerWarning: false,
};

export interface StatusSource {
  running: boolean;
  status(): EngineStatus;
}

const sameStatus = (a: EngineStatus, b: EngineStatus) =>
  a.running === b.running &&
  a.elapsed === b.elapsed &&
  a.key === b.key &&
  a.chord === b.chord &&
  a.voices === b.voices &&
  a.schedulerDelayMs === b.schedulerDelayMs &&
  a.schedulerWarning === b.schedulerWarning;

/**
 * Poll engine telemetry at a human-visible rate (4 Hz) instead of per frame,
 * and only re-render when a displayed value actually changed.
 */
export function useEngineStatus(source: StatusSource, intervalMs = 250): EngineStatus {
  const [status, setStatus] = useState<EngineStatus>(EMPTY_STATUS);

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = source.status();
      next.elapsed = Math.floor(next.elapsed);
      setStatus((previous) => (sameStatus(previous, next) ? previous : next));
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [source, intervalMs]);

  return status;
}
