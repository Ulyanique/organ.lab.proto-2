interface StatusBarProps {
  running: boolean;
  keyName: string;
  chord: string;
  nodeCount: number;
  edgeCount: number;
  saved: boolean;
  /** Transient message (import result, clipboard failure…). */
  notice?: string | null;
  /** How many nodes are selected (0 hides the hint). */
  selectedCount?: number;
}

/** Bottom bar: transport state, musical context and patch size. */
export function StatusBar({
  running,
  keyName,
  chord,
  nodeCount,
  edgeCount,
  saved,
  notice = null,
  selectedCount = 0,
}: StatusBarProps) {
  return (
    <footer className="flex h-7 shrink-0 items-center gap-6 border-t border-[#222228] px-4 text-[10px] uppercase tracking-[0.18em] text-[#6a6a73]">
      <span className="flex items-center gap-2">
        <span
          className={`block h-[6px] w-[6px] ${running ? "bg-white" : "border border-[#6a6a73]"}`}
          aria-hidden="true"
        />
        {running ? "Играет" : "Пауза"}
      </span>
      <span>
        Лад <span className="normal-case tracking-[0.06em] text-[#cfcfd6]">{keyName}</span>
      </span>
      <span>
        Аккорд <span className="normal-case tracking-[0.06em] text-[#cfcfd6]">{chord}</span>
      </span>
      {selectedCount > 0 && (
        <span className="normal-case tracking-normal text-[#9a9aa4]">
          Выбрано {selectedCount} · Del — удалить, ↑↓←→ — сдвиг
        </span>
      )}
      <span className="ml-auto">
        Узлов {nodeCount} · Связей {edgeCount}
        <span aria-live="polite" className="ml-3 normal-case tracking-normal text-[#5d5d66]">
          {saved ? "сохранено" : "сохраняем…"}
        </span>
      </span>
      <span aria-live="polite" role="status" className="normal-case tracking-normal text-[#9a9aa4]">
        {notice}
      </span>
    </footer>
  );
}
