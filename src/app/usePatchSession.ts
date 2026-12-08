import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { engine } from "../audio/engine";
import { playTestTone, playToneInContext } from "../audio/diagnostic";
import type { NodeType } from "../core/schema";
import { SPECS, nodeHeight, type Params } from "../graph/spec";
import { PRESETS, buildDefaultGraph } from "../graph/presets";
import { loadFromStorage } from "../graph/persistence";
import { takeLinkFromLocation } from "./patchTransfer";
import {
  PASTE_OFFSET,
  copySelection,
  parseSelection,
  pasteSelection,
  type SelectionPayload,
} from "../graph/clipboard";
import type { ImportOutcome } from "../graph/interchange";
import type { Graph, PortRef } from "../graph/types";
import { useAutosave } from "../ui/hooks/useAutosave";
import { EMPTY_SELECTION, prune, type Selection } from "../ui/lib/selection";
import { placeContextNode, snapPoint } from "../ui/lib/viewport";
import {
  findSlot,
  readLibrary,
  removeSlot,
  renameSlot,
  saveSlot,
  summarize,
  writeLibrary,
  type PatchSlot,
} from "../graph/library";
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
  // A share link wins over the autosaved patch: it is an explicit user action.
  const initial = useMemo(() => {
    const shared = takeLinkFromLocation();
    if (shared?.ok) return { graph: shared.graph, isDefault: false };
    let isDefault = false;
    const graph = loadFromStorage(window.localStorage, () => {
      isDefault = true;
      return buildDefaultGraph();
    });
    return { graph, isDefault };
  }, []);
  const initialGraph = initial.graph;

  const history = usePatchHistory(initialGraph);
  const { graph, dispatch } = history;
  const viewport = useViewport(containerRef, graph.nodes);
  const [activePreset, setActivePreset] = useState<string | null>(
    initial.isDefault ? (PRESETS.find((p) => p.id === "crypt")?.id ?? null) : null,
  );
  const [running, setRunning] = useState(false);
  const [saved, setSaved] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const hasMounted = useRef(false);

  const status = useEngineStatus(engine);

  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  // Keep the selection valid across delete, undo, import and preset switches.
  const liveSelection = useMemo(
    () =>
      prune(
        selection,
        graph.nodes.map((node) => node.id),
      ),
    [graph.nodes, selection],
  );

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
    try {
      const nowRunning = await engine.toggle();
      setRunning(nowRunning);
    } catch (error) {
      console.error("[audio] failed to start", error);
      setRunning(engine.running);
      setNotice("Не удалось запустить звук. Проверьте настройки браузера и консоль.");
    }
  }, []);

  const inspectAudio = useCallback(() => {
    const result = engine.outputDiagnostics();
    if (!result || !engine.running) {
      setNotice("Сначала запустите инструмент, затем нажмите «Диагностика».");
      return;
    }
    setNotice(
      `Аудио: ${result.state} · усиление ${result.gain.toFixed(2)} · вход ${result.input.toFixed(4)} · выход ${result.output.toFixed(4)}`,
    );
  }, []);

  const testAudio = useCallback(async () => {
    try {
      await playTestTone();
      setNotice("Тестовый сигнал: слышен ли короткий тон?");
    } catch (error) {
      console.error("[audio] test tone failed", error);
      setNotice("Не удалось запустить тест звука. Проверьте консоль браузера.");
    }
  }, []);

  const testEngineAudio = useCallback(async () => {
    if (!engine.context || !engine.running) {
      setNotice("Сначала запустите инструмент, затем проверьте его звук.");
      return;
    }
    try {
      await playToneInContext(engine.context);
      setNotice("Проверка движка: слышен ли короткий тон?");
    } catch (error) {
      console.error("[audio] engine tone failed", error);
      setNotice("Не удалось проверить звук движка. Проверьте консоль браузера.");
    }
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
    (type: NodeType, world?: { x: number; y: number }) => {
      const { width, height } = viewport.size();
      const center = {
        x: (width / 2 - viewport.view.x) / viewport.view.z,
        y: (height / 2 - viewport.view.y) / viewport.view.z,
      };
      const jitter = (graph.nodes.length % 5) * 18;
      const placed = world
        ? placeContextNode(
            viewport.view,
            world,
            { width, height },
            {
              width: SPECS[type].width,
              height: nodeHeight(SPECS[type]),
            },
          )
        : snapPoint({ x: center.x - 100 + jitter, y: center.y - 80 + jitter });
      dispatch({ type: "node/addAt", nodeType: type, x: placed.x, y: placed.y });
      setActivePreset(null);
    },
    [dispatch, graph.nodes.length, viewport],
  );

  const moveNode = useCallback(
    (id: string, x: number, y: number, group: symbol) =>
      history.dispatchGrouped({ type: "node/move", id, x, y }, group),
    [history.dispatchGrouped],
  );
  const moveNodes = useCallback(
    (moves: readonly { id: string; x: number; y: number }[], group: symbol) =>
      history.dispatchGrouped({ type: "node/moveMany", moves }, group),
    [history.dispatchGrouped],
  );

  /** Nudge the whole selection by a world-space delta (arrow keys). */
  const nudgeSelection = useCallback(
    (dx: number, dy: number) => {
      const ids = liveSelection.ids;
      if (ids.length === 0) return;
      const targets = new Set(ids);
      dispatch({
        type: "node/moveMany",
        moves: graph.nodes
          .filter((node) => targets.has(node.id))
          .map((node) => ({ id: node.id, x: node.x + dx, y: node.y + dy })),
      });
    },
    [dispatch, graph.nodes, liveSelection.ids],
  );

  /** Delete the whole selection as one undoable step. */
  const removeSelection = useCallback(() => {
    if (liveSelection.ids.length === 0) return;
    dispatch({ type: "node/removeMany", ids: liveSelection.ids });
    setSelection(EMPTY_SELECTION);
    setActivePreset(null);
  }, [dispatch, liveSelection.ids]);

  /** Select one node and centre the camera on it (command palette). */
  const focusNode = useCallback(
    (id: string) => {
      const node = graph.nodes.find((candidate) => candidate.id === id);
      if (!node) return;
      setSelection({ ids: [id], primary: id });
      viewport.centerOn({ x: node.x + 90, y: node.y + 60 });
    },
    [graph.nodes, viewport],
  );

  /**
   * Snapshot the selection for paste. The browser boundary writes the same
   * payload to the system clipboard, so fragments travel between tabs.
   */
  const [clipboard, setClipboard] = useState<SelectionPayload | null>(null);
  const copySelectionToClipboard = useCallback(() => {
    const payload = copySelection(graph, liveSelection.ids);
    if (!payload) return null;
    setClipboard(payload);
    setNotice(`Скопировано узлов ${payload.nodes.length}`);
    return payload;
  }, [graph, liveSelection.ids]);

  /**
   * Paste the internal clipboard (or an explicitly supplied payload).
   *
   * The graph is computed here, not in the reducer: ids must be generated once,
   * otherwise the selection would point at ids the reducer never created.
   */
  const pasteClipboard = useCallback(
    (payload?: SelectionPayload | null, offset = PASTE_OFFSET) => {
      const source = payload ?? clipboard;
      if (!source || source.nodes.length === 0) return;
      const result = pasteSelection(graph, source, { dx: offset, dy: offset });
      if (result.ids.length === 0) return;
      history.reset(result.graph);
      setSelection({ ids: result.ids, primary: result.ids[0] ?? null });
      setActivePreset(null);
    },
    [clipboard, graph, history],
  );

  /** Duplicate the selection one grid step diagonally, without touching the clipboard. */
  const duplicateSelection = useCallback(() => {
    const payload = copySelection(graph, liveSelection.ids);
    if (payload) pasteClipboard(payload);
  }, [graph, liveSelection.ids, pasteClipboard]);

  /** Paste whatever text the OS clipboard holds, but only if it is our format. */
  const pasteFromSystem = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.readText) return false;
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return false;
    }
    const payload = parseSelection(text);
    if (!payload) return false;
    pasteClipboard(payload);
    return true;
  }, [pasteClipboard]);

  const selectAll = useCallback(
    () =>
      setSelection({
        ids: graph.nodes.map((node) => node.id),
        primary: graph.nodes[0]?.id ?? null,
      }),
    [graph.nodes],
  );
  const patchParams = useCallback(
    (id: string, patch: Params, group?: symbol) => {
      const action = { type: "node/params" as const, id, patch };
      if (group) history.dispatchGrouped(action, group);
      else dispatch(action);
    },
    [dispatch, history.dispatchGrouped],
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
  const rewireEdge = useCallback(
    (id: string, to: PortRef) => dispatch({ type: "edge/rewire", id, to }),
    [dispatch],
  );
  const disconnectEdge = useCallback(
    (id: string) => dispatch({ type: "edge/disconnect", id }),
    [dispatch],
  );

  /** Centre the camera on the primary selection (context menu "В центр"). */
  const focusPrimary = useCallback(() => {
    if (liveSelection.primary) focusNode(liveSelection.primary);
  }, [focusNode, liveSelection.primary]);

  /**
   * Detach every cable touching the selection. Removing a node already drops its
   * edges, so this exists for the "keep the node, cut its wires" case — the one a
   * context menu is expected to offer.
   */
  const disconnectSelection = useCallback(() => {
    if (liveSelection.ids.length === 0) return;
    const selected = new Set(liveSelection.ids);
    const doomed = graph.edges.filter((edge) => selected.has(edge.from) || selected.has(edge.to));
    if (doomed.length === 0) {
      setNotice("У выделенных узлов нет связей");
      return;
    }
    for (const edge of doomed) dispatch({ type: "edge/disconnect", id: edge.id });
    setNotice(`Отсоединено связей ${doomed.length}`);
  }, [dispatch, graph.edges, liveSelection.ids]);

  /** Swap the whole patch (import, share link) and refit the camera. */
  const replaceGraph = useCallback(
    (next: Graph) => {
      history.reset(next);
      setActivePreset(null);
      setSelection(EMPTY_SELECTION);
      requestAnimationFrame(() => viewport.fit(next.nodes));
    },
    [history, viewport],
  );

  const importPatch = useCallback(
    (outcome: ImportOutcome) => {
      if (!outcome.ok) return outcome;
      replaceGraph(outcome.graph);
      return outcome;
    },
    [replaceGraph],
  );

  /**
   * Patch library: deliberate saves that live beside the autosaved document.
   *
   * Read once on mount (storage is synchronous by contract) and written back on
   * every mutation, so a reload never loses a save that the UI already confirmed.
   */
  const [library, setLibrary] = useState<PatchSlot[]>(() => readLibrary(window.localStorage));
  const librarySummaries = useMemo(() => summarize(library), [library]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const libraryBodies = useMemo(() => new Map(library.map((slot) => [slot.id, slot])), [library]);

  const commitLibrary = useCallback((next: PatchSlot[]): boolean => {
    const written = writeLibrary(window.localStorage, next);
    if (!written.ok) {
      setLibraryError(written.message);
      return false;
    }
    setLibraryError(null);
    setLibrary(next);
    return true;
  }, []);

  const saveToLibrary = useCallback(
    (name: string, replaceId?: string) => {
      const result = saveSlot(library, { name, graph, replaceId });
      if (!result.ok) {
        setLibraryError(result.message);
        return;
      }
      if (commitLibrary(result.value)) {
        setNotice(replaceId ? `Слот «${name}» обновлён` : `Патч сохранён: «${name}»`);
      }
    },
    [commitLibrary, graph, library],
  );

  const loadFromLibrary = useCallback(
    (id: string) => {
      const slot = findSlot(library, id);
      if (!slot) {
        setLibraryError("Слот не найден");
        return;
      }
      replaceGraph(slot.graph);
      setNotice(`Открыт слот «${slot.name}»`);
    },
    [library, replaceGraph],
  );

  const renameLibrarySlot = useCallback(
    (id: string, name: string) => {
      const result = renameSlot(library, id, name);
      if (!result.ok) {
        setLibraryError(result.message);
        return;
      }
      commitLibrary(result.value);
    },
    [commitLibrary, library],
  );

  const deleteLibrarySlot = useCallback(
    (id: string) => {
      const result = removeSlot(library, id);
      if (!result.ok) {
        setLibraryError(result.message);
        return;
      }
      if (commitLibrary(result.value)) setNotice("Слот удалён");
    },
    [commitLibrary, library],
  );

  const flashNotice = useCallback((message: string) => setNotice(message), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(
      () => setNotice(null),
      notice.startsWith("Аудио:") ? 30000 : 4000,
    );
    return () => window.clearTimeout(timer);
  }, [notice]);

  return {
    graph,
    selection: liveSelection,
    setSelection,
    moveNodes,
    nudgeSelection,
    removeSelection,
    selectAll,
    focusNode,
    copySelectionToClipboard,
    library: librarySummaries,
    libraryBodies,
    libraryError,
    saveToLibrary,
    loadFromLibrary,
    renameLibrarySlot,
    deleteLibrarySlot,
    pasteClipboard,
    duplicateSelection,
    pasteFromSystem,
    hasClipboard: clipboard !== null,
    notice,
    flashNotice,
    replaceGraph,
    importPatch,
    history,
    viewport,
    status,
    running,
    saved,
    activePreset,
    toggleTransport,
    testAudio,
    inspectAudio,
    testEngineAudio,
    selectPreset,
    addNode,
    moveNode,
    patchParams,
    removeNode,
    connectPorts,
    rewireEdge,
    disconnectEdge,
    focusPrimary,
    disconnectSelection,
  };
}

export type PatchSession = ReturnType<typeof usePatchSession>;
export type { Graph };
