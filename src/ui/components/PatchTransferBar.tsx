import { useRef } from "react";
import { Button } from "./Button";

interface PatchTransferBarProps {
  onExport: () => void;
  onShare: () => void;
  onImportFile: (file: File) => void;
  /** Disabled while the audio engine is starting or the patch is empty. */
  disabled?: boolean;
}

/**
 * Header cluster for patch interchange: export a `.organum.json`, copy a share
 * link, or load a patch file. The file picker is a visually hidden input driven
 * by the button, so both mouse and keyboard users get the native dialog.
 */
export function PatchTransferBar({
  onExport,
  onShare,
  onImportFile,
  disabled = false,
}: PatchTransferBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex items-center gap-2" role="group" aria-label="Обмен патчами">
      <span className="mr-1 text-[9px] uppercase tracking-[0.25em] text-[#5d5d66]">Обмен</span>
      <Button
        variant="outline"
        className="px-3 py-1.5 text-[10px] uppercase tracking-[0.18em]"
        disabled={disabled}
        onClick={onExport}
      >
        Экспорт
      </Button>
      <Button
        variant="outline"
        className="px-3 py-1.5 text-[10px] uppercase tracking-[0.18em]"
        disabled={disabled}
        onClick={onShare}
      >
        Ссылка
      </Button>
      <Button
        variant="outline"
        className="px-3 py-1.5 text-[10px] uppercase tracking-[0.18em]"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        Импорт
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        aria-label="Файл патча"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Reset so picking the same file twice still fires `change`.
          event.target.value = "";
          if (file) onImportFile(file);
        }}
      />
    </div>
  );
}
