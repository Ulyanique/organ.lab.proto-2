import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { engine } from "../audio/engine";
import type { NodeType } from "../core/schema";
import type { Params } from "../graph/spec";
import { PRESETS, buildDefaultGraph } from "../graph/presets";
import { loadFromStorage } from "../graph/persistence";
import type { Graph, PortRef } from "../graph/types";
import { useAutosave } from "../ui/hooks/useAutosave";
import { useEngineStatus } from "../ui/hooks/useEngineStatus";
import { usePatchHistory } from "../ui/hooks/usePatchHistory";
import { useViewport } from "../ui/hooks/useViewport";

/**
 * The single stateful boundary of the application.
 *
 * Everything below this hook (graph, engine, viewport, UI) is a pure module; all
 * side effects — storage, audio, keyboard — are coordinated here.
 */
export function usePatchSession(containerRef: React.RefObject<HTMLDivElement | null>) {
  const initialGraph = useMemo(() => loadFromStorage(window.localStorage, buildDefaultGraph), []);

  const history = usePatchHistory(initialGraph);
  const { graph, dispatch } = history;
  const viewport = useViewport(containerRef, graph.nodes);
  const [activePreset, setActivePreset] = useState<string | null>(
    PRESETS.find((p) => p.id === "crypt")?.id ?? null,
  );
  const [running, setRunning] = useState(false);
  const [saved, setSaved] = useState(true);
  const hasMounted = useRef(false);

  const status = useEngineStatus(engine);

  // Keep the audio runtime in sync with the declarative patch.
  useEffect(() => {
    engine.setGraph(graph);
  }, [graph]);

  // Debounced persistence + "saved" indicator.
  useAutosave(graph, (ok) => setSaved(ok));

  // First fit once nodes and layout are known.
  useEffect(() => {
    if (hasMounted.current) return;
    hasMounted.current = true;
    viewport.fit(graph.nodes);
  }, [graph.nodes, viewport]);

  const toggleTransport = useCallback(async () => {
    const nowRunning = await engine.toggle();
    setRunning(nowRunning);
  }, []);

  const selectPreset = useCallback(
    (id: string) => {
      const preset = PRESETS.find((p) => p.id === id);
      if (!preset) return;
      const next = preset.build();
      history.reset(next);
      setActivePreset(id);
      requestAnimationFrame(() => viewport.fit(next.nodes));
    },
    [history, viewport],
  );

  const addNode = useCallback(
    (type: NodeType) => {
      const { width, height } = viewport.size();
      const center = {
        x: (width / 2 - viewport.view.x) / viewport.view.z,
        y: (height / 2 - viewport.view.y) / viewport.view.z,
      };
      const jitter = (graph.nodes.length % 5) * 18;
      dispatch({
        type: "node/addAt",
        nodeType: type,
        x: Math.round(center.x - 100 + jitter),
        y: Math.round(center.y - 80 + jitter),
      });
      setActivePreset(null);
    },
    [dispatch, graph.nodes.length, viewport],
  );

  const moveNode = useCallback(
    (id: string, x: number, y: number) => dispatch({ type: "node/move", id, x, y }),
    [dispatch],
  );
  const patchParams = useCallback(
    (id: string, patch: Params) => dispatch({ type: "node/params", id, patch }),
    [dispatch],
  );
  const removeNode = useCallback(
    (id: string) => {
      dispatch({ type: "node/remove", id });
      setActivePreset(null);
    },
    [dispatch],
  );
  const connectPorts = useCallback(
    (from: PortRef, to: PortRef) => dispatch({ type: "edge/connect", from, to }),
    [dispatch],
  );
  const disconnectEdge = useCallback(
    (id: string) => dispatch({ type: "edge/disconnect", id }),
    [dispatch],
  );

  return {
    graph,
    history,
    viewport,
    status,
    running,
    saved,
    activePreset,
    toggleTransport,
    selectPreset,
    addNode,
    moveNode,
    patchParams,
    removeNode,
    connectPorts,
    disconnectEdge,
  };
}

export type PatchSession = ReturnType<typeof usePatchSession>;
export type { Graph };
