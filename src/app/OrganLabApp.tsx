import { useCallback, useMemo, useRef, useState } from "react";
import { PRESETS } from "../graph/presets";
import { railIsDrawer } from "../ui/lib/device";
import { useDevice } from "../ui/hooks/useDevice";
import { useHotkeys } from "../ui/hooks/useHotkeys";
import { Header } from "../ui/components/Header";
import { NodePalette } from "../ui/components/NodePalette";
import { PatchCanvas } from "../ui/components/PatchCanvas";
import { CommandPalette } from "../ui/components/CommandPalette";
import { HistoryControls } from "../ui/components/HistoryControls";
import { LibraryControls } from "../ui/components/LibraryControls";
import { PatchTransferBar } from "../ui/components/PatchTransferBar";
import { StatusBar } from "../ui/components/StatusBar";
import type { Command } from "../ui/lib/commands";
import { copySelectionText, copyShareLink, exportPatch, importPatchFile } from "./patchTransfer";
import { usePatchSession } from "./usePatchSession";

/** Root screen: composes the session hook with presentation-only components. */
export function OrganLabApp() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const session = usePatchSession(containerRef);
  const device = useDevice();
  const railAsDrawer = railIsDrawer(device);
  const { history, viewport, status } = session;

  /** Ctrl/Cmd+C — keep the payload in-app and, best-effort, in the OS clipboard. */
  const copyCurrentSelection = useCallback(async () => {
    const payload = session.copySelectionToClipboard();
    if (!payload) return;
    await copySelectionText(payload);
  }, [session]);

  /**
   * Ctrl/Cmd+V — prefer the OS clipboard so fragments can arrive from another tab;
   * fall back to the in-app clipboard when the browser denies clipboard reads.
   */
  const pasteClipboard = useCallback(async () => {
    const pasted = await session.pasteFromSystem();
    if (!pasted) session.pasteClipboard();
  }, [session]);

  const hotkeys = useMemo(
    () => ({
      onToggle: () => void session.toggleTransport(),
      onUndo: history.undo,
      onRedo: history.redo,
      onFit: () => viewport.fit(),
      onPalette: () => setPaletteOpen(true),
      onDelete: session.removeSelection,
      onSelectAll: session.selectAll,
      onNudge: session.nudgeSelection,
      onCopy: () => void copyCurrentSelection(),
      onPaste: () => void pasteClipboard(),
      onDuplicate: session.duplicateSelection,
    }),
    [session, history.undo, history.redo, viewport, copyCurrentSelection, pasteClipboard],
  );
  useHotkeys(hotkeys);

  const presets = useMemo(() => PRESETS.map(({ id, name }) => ({ id, name })), []);

  const exportCurrentPatch = useCallback(() => {
    const { fileName } = exportPatch(session.graph, viewport.view);
    session.flashNotice(`Экспортировано: ${fileName}`);
  }, [session, viewport.view]);

  const shareCurrentPatch = useCallback(async () => {
    const { ok } = await copyShareLink(session.graph, viewport.view);
    session.flashNotice(ok ? "Ссылка скопирована" : "Не удалось скопировать ссылку");
  }, [session, viewport.view]);

  const importPatch = useCallback(
    async (file: File) => {
      const outcome = await importPatchFile(file);
      if (!outcome.ok) {
        session.flashNotice(outcome.message);
        return;
      }
      session.importPatch(outcome);
      session.flashNotice(
        `Импортировано узлов ${outcome.stats.nodes}, связей ${outcome.stats.edges}`,
      );
    },
    [session],
  );

  /**
   * Action dispatch by id: one switch, so the palette and the context menu stay
   * dumb lists and every action goes through the session API the keyboard uses.
   */
  const runCommandById = useCallback(
    (id: string) => {
      const [kind, value] = id.split(":");
      switch (`${kind}:${value}`) {
        case "patch:export":
          exportCurrentPatch();
          return;
        case "patch:share":
          void shareCurrentPatch();
          return;
        case "patch:import":
          document.querySelector<HTMLInputElement>('input[aria-label="Файл патча"]')?.click();
          return;
        case "view:fit":
          viewport.fit();
          return;
        case "selection:all":
          session.selectAll();
          return;
        case "selection:delete":
          session.removeSelection();
          return;
        case "selection:copy":
          void copyCurrentSelection();
          return;
        case "selection:paste":
          void pasteClipboard();
          return;
        case "selection:duplicate":
          session.duplicateSelection();
          return;
        case "history:undo":
          history.undo();
          return;
        case "history:redo":
          history.redo();
          return;
        case "node:focus":
          session.focusPrimary();
          return;
        case "node:disconnect":
          session.disconnectSelection();
          return;
        case "edge:delete":
          if (value) session.disconnectEdge(value);
          return;
        default:
          break;
      }
      if (kind === "preset" && value) {
        session.selectPreset(value);
        return;
      }
      // `node-add:<type>` inserts a node, `node-focus:<id>` centres the camera on one.
      if (kind === "node-add" && value) {
        session.addNode(value as Parameters<typeof session.addNode>[0]);
        return;
      }
      if (kind === "node-focus" && value) {
        session.focusNode(value);
      }
    },
    [
      copyCurrentSelection,
      exportCurrentPatch,
      history,
      pasteClipboard,
      session,
      shareCurrentPatch,
      viewport,
    ],
  );

  /** Adapter for the palette, which passes a whole `Command`. */
  const runCommand = useCallback(
    (command: Command) => runCommandById(command.id),
    [runCommandById],
  );

  return (
    <div className="relative flex h-full flex-col bg-[#08080a] text-[#cfcfd6]">
      <Header
        compact={device.size === "compact"}
        onOpenNodes={railAsDrawer ? () => setDrawerOpen(true) : undefined}
        presets={presets}
        activePreset={session.activePreset}
        elapsed={status.elapsed}
        running={session.running}
        onSelectPreset={session.selectPreset}
        onToggleTransport={() => void session.toggleTransport()}
        onTestAudio={() => void (session.running ? session.testEngineAudio() : session.testAudio())}
        onInspectAudio={session.inspectAudio}
        history={
          <HistoryControls
            snapshot={history.snapshot}
            undoLabel={history.undoLabel}
            redoLabel={history.redoLabel}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            open={historyOpen}
            onToggleOpen={() => setHistoryOpen((open) => !open)}
            onClose={() => setHistoryOpen(false)}
            onUndo={history.undo}
            onRedo={history.redo}
          />
        }
        library={
          <LibraryControls
            slots={session.library}
            bodies={session.libraryBodies}
            error={session.libraryError}
            onSaveNew={(name) => session.saveToLibrary(name)}
            onReplace={(id, name) => session.saveToLibrary(name, id)}
            onLoad={session.loadFromLibrary}
            onRename={session.renameLibrarySlot}
            onDelete={session.deleteLibrarySlot}
          />
        }
        transfer={
          <PatchTransferBar
            onExport={exportCurrentPatch}
            onShare={() => void shareCurrentPatch()}
            onImportFile={(file) => void importPatch(file)}
            disabled={session.graph.nodes.length === 0}
          />
        }
      />

      <div className="flex min-h-0 flex-1">
        {/* Wide screens keep the catalogue as a permanent rail; compact ones fold it
            into a drawer, because 176 px of a 700 px canvas is the difference
            between usable and not. */}
        {!railAsDrawer && <NodePalette onAdd={session.addNode} pointer={device.pointer} />}
        {railAsDrawer && drawerOpen && (
          <>
            <div
              className="absolute inset-0 z-30 bg-black/50"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="absolute inset-y-0 left-0 z-40 pt-12 pb-7">
              <NodePalette
                variant="drawer"
                pointer={device.pointer}
                onAdd={(type) => {
                  session.addNode(type);
                  setDrawerOpen(false);
                }}
                onClose={() => setDrawerOpen(false)}
              />
            </div>
          </>
        )}

        <main className="relative min-w-0 flex-1">
          <PatchCanvas
            graph={session.graph}
            view={viewport.view}
            containerRef={containerRef}
            onViewChange={viewport.setView}
            onMove={session.moveNode}
            onParams={session.patchParams}
            onRemove={session.removeNode}
            onConnect={session.connectPorts}
            onDisconnect={session.disconnectEdge}
            onZoomBy={viewport.zoomBy}
            onFit={() => viewport.fit()}
            selection={session.selection}
            onSelect={session.setSelection}
            onMoveMany={session.moveNodes}
            size={viewport.boxSize}
            onNavigate={viewport.centerOn}
            onCommand={runCommandById}
            pointer={device.pointer}
            menuFlags={{
              hasClipboard: session.hasClipboard,
              canUndo: history.canUndo,
              canRedo: history.canRedo,
            }}
          />
          {!session.running && status.elapsed === 0 && (
            <div className="pointer-events-none absolute left-4 top-4 text-[10px] uppercase tracking-[0.25em] text-[#5d5d66]">
              Нажмите «Запуск» или пробел
            </div>
          )}
        </main>
      </div>

      {paletteOpen && (
        <CommandPalette
          nodes={session.graph.nodes}
          presets={presets}
          hasSelection={session.selection.ids.length > 0}
          hasClipboard={session.hasClipboard}
          undoLabel={history.undoLabel}
          redoLabel={history.redoLabel}
          onClose={() => setPaletteOpen(false)}
          onRun={runCommand}
        />
      )}

      <StatusBar
        running={session.running}
        keyName={status.key}
        chord={status.chord}
        nodeCount={session.graph.nodes.length}
        edgeCount={session.graph.edges.length}
        saved={session.saved}
        notice={session.notice}
        selectedCount={session.selection.ids.length}
      />
    </div>
  );
}
