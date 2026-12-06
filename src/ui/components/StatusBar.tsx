interface StatusBarProps {
  running: boolean;
  keyName: string;
  chord: string;
  nodeCount: number;
  edgeCount: number;
  saved: boolean;
  schedulerDelayMs?: number | null;
  schedulerWarning?: boolean;
  voices?: number;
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
  schedulerDelayMs = null,
  schedulerWarning = false,
  voices = 0,
  notice = null,
  selectedCount = 0,
}: StatusBarProps) {
  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 overflow-x-auto whitespace-nowrap border-t border-[#222228] px-4 text-[10px] uppercase tracking-[0.18em] text-[#6a6a73]">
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
      <span title="Примерное число звучащих и затухающих голосов всех органов">
        Голосов: {voices}
      </span>
      {running && (
        <span
          className={`normal-case tracking-normal ${schedulerDelayMs !== null && schedulerDelayMs >= 100 ? "text-amber-400" : "text-[#9a9aa4]"}`}
          title="Максимальная задержка обработки сообщений таймера за 5 секунд (в резервном режиме — задержка интервала). Это не загрузка CPU и не измерение аудиопотока; щелчки возможны и при малой задержке."
        >
          Планировщик: {schedulerDelayMs === null ? "—" : `${schedulerDelayMs} мс`}
        </span>
      )}
      <span
        aria-live="polite"
        className="normal-case tracking-normal text-amber-400"
        title="За 5 секунд обнаружены три или более эпизода задержек от 100 мс, разделённые промежутками не менее 500 мс. Это эвристика задержек основного потока, а не загрузка CPU или аудиопотока; она не обнаруживает все щелчки и выпадения. Попробуйте уменьшить число голосов или визуализаторов."
      >
        {running && schedulerWarning ? "Повторяются задержки планировщика" : ""}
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
