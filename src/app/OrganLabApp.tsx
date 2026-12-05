import { useCallback, useMemo, useRef } from "react";
import { PRESETS } from "../graph/presets";
import { useHotkeys } from "../ui/hooks/useHotkeys";
import { Header } from "../ui/components/Header";
import { NodePalette } from "../ui/components/NodePalette";
import { PatchCanvas } from "../ui/components/PatchCanvas";
import { PatchTransferBar } from "../ui/components/PatchTransferBar";
import { StatusBar } from "../ui/components/StatusBar";
import { copyShareLink, exportPatch, importPatchFile } from "./patchTransfer";
import { usePatchSession } from "./usePatchSession";

/** Root screen: composes the session hook with presentation-only components. */
export function OrganLabApp() {
  const containerRef = useRef<HTMLDivElement>(null);
  const session = usePatchSession(containerRef);
  const { history, viewport, status } = session;

  const hotkeys = useMemo(
    () => ({
      onToggle: () => void session.toggleTransport(),
      onUndo: history.undo,
      onRedo: history.redo,
      onFit: () => viewport.fit(),
      onDelete: session.removeSelection,
      onSelectAll: session.selectAll,
      onNudge: session.nudgeSelection,
    }),
    [session, history.undo, history.redo, viewport],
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

  return (
    <div className="flex h-full flex-col bg-[#08080a] text-[#cfcfd6]">
      <Header
        presets={presets}
        activePreset={session.activePreset}
        elapsed={status.elapsed}
        running={session.running}
        onSelectPreset={session.selectPreset}
        onToggleTransport={() => void session.toggleTransport()}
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
        <NodePalette onAdd={session.addNode} />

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
          />
          {!session.running && status.elapsed === 0 && (
            <div className="pointer-events-none absolute left-4 top-4 text-[10px] uppercase tracking-[0.25em] text-[#5d5d66]">
              Нажмите «Запуск» или пробел
            </div>
          )}
        </main>
      </div>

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
