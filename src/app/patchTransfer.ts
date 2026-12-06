/**
 * Browser-side patch transfer: file download, file import, share links.
 *
 * This is the only place where interchange meets the DOM. The pure format logic
 * lives in `src/graph/interchange.ts`; everything here is injectable so tests can
 * run without a real download dialog, clipboard permission or navigation.
 */
import {
  PATCH_EXTENSION,
  PATCH_MIME,
  envelopeToJson,
  parseEnvelope,
  parseLink,
  toEnvelope,
  toLink,
  type ImportOutcome,
  type PatchView,
} from "../graph/interchange";
import { selectionToJson, type SelectionPayload } from "../graph/clipboard";
import type { Graph } from "../graph/types";

export type DownloadSink = (filename: string, content: string, mime: string) => void;

export interface TransferDeps {
  /** Full page URL used as the base for share links. */
  href?: string;
  /** Writes a file to the user's disk. */
  download?: DownloadSink;
  /** Clipboard writer; resolves to `false` when unavailable. */
  writeClipboard?: (text: string) => Promise<boolean>;
}

/** `organum-2026-12-05-1432` — filesystem-safe and sortable. */
export function suggestFileName(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate()),
    "-",
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
  ].join("");
  return `organum-${stamp}${PATCH_EXTENSION}`;
}

/** Everything needed to write a patch file — pure, no DOM. */
export function patchFile(
  graph: Graph,
  options: { view?: PatchView; savedAt?: string; fileName?: string } = {},
): { fileName: string; content: string } {
  const savedAt = options.savedAt;
  const envelope = toEnvelope(graph, { view: options.view, savedAt });
  return {
    fileName: options.fileName ?? suggestFileName(savedAt ? new Date(savedAt) : undefined),
    content: envelopeToJson(envelope),
  };
}

/** Default download sink: Blob + temporary anchor, revoked right after. */
export const downloadFile: DownloadSink = (fileName, content, mime) => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

/** Export a patch as a `.organum.json` file. Returns what was written. */
export function exportPatch(
  graph: Graph,
  view?: PatchView,
  deps: TransferDeps = {},
): { fileName: string; content: string } {
  const file = patchFile(graph, { view });
  (deps.download ?? downloadFile)(file.fileName, file.content, PATCH_MIME);
  return file;
}

/** Read a user-picked file and parse it. Never throws. */
export async function importPatchFile(file: Blob): Promise<ImportOutcome> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { ok: false, code: "not-json", message: "Не удалось прочитать файл" };
  }
  return parseEnvelope(text);
}

/** Build a shareable link for the current patch. */
export function shareLink(graph: Graph, view?: PatchView, href?: string): string {
  const base = href ?? (typeof window === "undefined" ? "" : window.location.href);
  return toLink(base, toEnvelope(graph, { view }));
}

/** Clipboard writer: injected in tests, `navigator.clipboard` in the browser. */
function clipboardWriter(deps: TransferDeps): (text: string) => Promise<boolean> {
  return (
    deps.writeClipboard ??
    (async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    })
  );
}

/** Copy a share link; resolves to `false` when the clipboard is unavailable. */
export async function copyShareLink(
  graph: Graph,
  view?: PatchView,
  deps: TransferDeps = {},
): Promise<{ ok: boolean; link: string }> {
  const link = shareLink(graph, view, deps.href);
  const ok = await clipboardWriter(deps)(link);
  return { ok, link };
}

/** Copy a selection (+ its internal cables) as text for the system clipboard. */
export async function copySelectionText(
  payload: SelectionPayload,
  deps: TransferDeps = {},
): Promise<boolean> {
  return clipboardWriter(deps)(selectionToJson(payload));
}

export interface LocationLike {
  href: string;
  hash: string;
}

export interface HistoryLike {
  replaceState(data: unknown, unused: string, url?: string): void;
}

/**
 * Read a patch from the current location hash (share link), then strip the hash
 * through `replaceState` so a reload does not re-import over newer edits.
 */
export function takeLinkFromLocation(
  location: LocationLike = window.location,
  history: HistoryLike = window.history,
): ImportOutcome | null {
  if (!location.hash.includes("#patch=")) return null;
  const outcome = parseLink(location.hash);
  try {
    const clean = `${location.href.slice(0, location.href.indexOf("#"))}`;
    history.replaceState(null, "", clean);
  } catch {
    /* replaceState can be blocked (file://, sandboxed iframe) — not fatal. */
  }
  return outcome;
}
