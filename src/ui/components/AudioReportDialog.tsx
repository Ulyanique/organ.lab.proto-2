import { useEffect, useRef, useState } from "react";

interface AudioReportDialogProps {
  report: string;
  onRefresh: () => void;
  onClose: () => void;
  /** Injectable clipboard writer for testing; absent clipboard rejects gracefully. */
  writeText?: (text: string) => Promise<void>;
}

export function AudioReportDialog({
  report,
  onRefresh,
  onClose,
  writeText,
}: AudioReportDialogProps) {
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    textRef.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      if (previous?.isConnected) previous.focus();
    };
  }, [onClose]);

  const copy = async () => {
    try {
      if (writeText) await writeText(report);
      else {
        if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
        await navigator.clipboard.writeText(report);
      }
      setMessage("Отчёт скопирован.");
    } catch {
      textRef.current?.focus();
      textRef.current?.select();
      setMessage("Не удалось скопировать автоматически. Текст выделен — скопируйте вручную.");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
      {/* Keyboard handling traps focus inside the modal and prevents Space toggling playback. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="audio-report-title"
        onKeyDown={(event) => {
          if (event.key === " " && event.target instanceof HTMLButtonElement)
            event.stopPropagation();
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>("textarea, button:not([disabled])"),
          );
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        className="w-full max-w-2xl border border-[#4c4c59] bg-[#0d0d10] p-4 text-[#e6e6ea] shadow-xl"
      >
        <h2 id="audio-report-title" className="mb-2 text-sm">
          Отчёт о звуке
        </h2>
        <p className="mb-3 text-xs text-[#aaaab5]">
          Проверьте содержимое перед копированием. Данные никуда не отправляются автоматически.
        </p>
        <textarea
          ref={textRef}
          aria-label="Текст отчёта о звуке"
          readOnly
          value={report}
          rows={12}
          className="w-full resize-y border border-[#44444f] bg-[#15151b] p-2 font-mono text-xs leading-relaxed text-[#e6e6ea]"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="border border-[#55555e] px-3 py-2 text-xs hover:bg-white hover:text-black"
            onClick={() => void copy()}
          >
            Скопировать отчёт
          </button>
          <button
            type="button"
            className="border border-[#55555e] px-3 py-2 text-xs hover:bg-white hover:text-black"
            onClick={() => {
              onRefresh();
              setMessage("");
            }}
          >
            Обновить снимок
          </button>
          <button
            type="button"
            className="border border-[#55555e] px-3 py-2 text-xs hover:bg-white hover:text-black"
            onClick={onClose}
          >
            Закрыть
          </button>
        </div>
        <p aria-live="polite" className="mt-2 text-xs text-[#aaaab5]">
          {message}
        </p>
      </section>
    </div>
  );
}
