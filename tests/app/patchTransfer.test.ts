import { describe, expect, it, vi } from "vitest";
import {
  copySelectionText,
  copyShareLink,
  downloadFile,
  exportPatch,
  importPatchFile,
  patchFile,
  shareLink,
  suggestFileName,
  takeLinkFromLocation,
} from "../../src/app/patchTransfer";
import { EXCHANGE_FORMAT, parseEnvelope, parseLink, toEnvelope } from "../../src/graph/interchange";
import { copySelection, parseSelection } from "../../src/graph/clipboard";
import { buildDefaultGraph } from "../../src/graph/presets";

const graph = buildDefaultGraph();

describe("suggestFileName", () => {
  it("is timestamped, sortable and uses the canonical extension", () => {
    const name = suggestFileName(new Date("2026-12-05T14:32:00Z"));
    expect(name).toBe("organum-20261205-1432.organum.json");
  });
});

describe("patchFile", () => {
  it("produces a self-describing envelope with the viewport", () => {
    const file = patchFile(graph, {
      savedAt: "2026-12-05T14:32:00.000Z",
      view: { x: 5, y: 6, z: 0.8 },
    });
    expect(file.fileName).toBe("organum-20261205-1432.organum.json");
    const payload = JSON.parse(file.content) as Record<string, unknown>;
    expect(payload.format).toBe(EXCHANGE_FORMAT);
    expect(payload.view).toEqual({ x: 5, y: 6, z: 0.8 });
  });

  it("honours an explicit file name", () => {
    expect(patchFile(graph, { fileName: "my-patch.json" }).fileName).toBe("my-patch.json");
  });
});

describe("exportPatch", () => {
  it("hands the serialised patch to the download sink", () => {
    const download = vi.fn();
    const result = exportPatch(graph, { x: 0, y: 0, z: 1 }, { download });
    expect(download).toHaveBeenCalledTimes(1);
    const [fileName, content, mime] = download.mock.calls[0] as [string, string, string];
    expect(fileName).toMatch(/\.organum\.json$/);
    expect(mime).toBe("application/json");
    expect(parseEnvelope(content).ok).toBe(true);
    expect(result.content).toBe(content);
  });
});

describe("downloadFile", () => {
  it("clicks a temporary anchor and revokes the object URL", () => {
    const createUrl = vi.fn(() => "blob:patch");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    downloadFile("patch.organum.json", "{}", "application/json");

    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith("blob:patch");
    expect(document.querySelector("a[download]")).toBeNull();
  });
});

describe("importPatchFile", () => {
  it("parses a valid file", async () => {
    const content = patchFile(graph).content;
    const outcome = await importPatchFile(new Blob([content]));
    expect(outcome.ok).toBe(true);
  });

  it("reports a readable error for garbage", async () => {
    const outcome = await importPatchFile(new Blob(["not json"]));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.code).toBe("not-json");
  });

  it("survives a file that cannot be read", async () => {
    const broken = { text: () => Promise.reject(new Error("io")) } as unknown as Blob;
    const outcome = await importPatchFile(broken);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.message).toBe("Не удалось прочитать файл");
  });
});

describe("share links", () => {
  it("builds a link against the given base", () => {
    const link = shareLink(graph, { x: 0, y: 0, z: 1 }, "https://lab.example/app");
    expect(link).toContain("#patch=");
    expect(parseLink(link).ok).toBe(true);
  });

  it("copies through the injected clipboard writer", async () => {
    const writeClipboard = vi.fn(async () => true);
    const result = await copyShareLink(graph, undefined, {
      href: "https://lab.example/app",
      writeClipboard,
    });
    expect(result.ok).toBe(true);
    expect(writeClipboard).toHaveBeenCalledWith(result.link);
  });

  it("falls back to the navigator clipboard and reports failure", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
    });
    const result = await copyShareLink(graph, undefined, { href: "https://lab.example/app" });
    expect(result.ok).toBe(false);
  });

  it("uses the navigator clipboard when it works", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const result = await copyShareLink(graph, undefined, { href: "https://lab.example/app" });
    expect(result.ok).toBe(true);
    expect(writeText).toHaveBeenCalledOnce();
  });
});

describe("takeLinkFromLocation", () => {
  it("imports the hash and strips it with replaceState", () => {
    const link = shareLink(graph, undefined, "https://lab.example/app");
    const hash = link.slice(link.indexOf("#"));
    const replaceState = vi.fn();
    const outcome = takeLinkFromLocation(
      { href: `https://lab.example/app${hash}`, hash },
      { replaceState },
    );
    expect(outcome?.ok).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(null, "", "https://lab.example/app");
  });

  it("ignores locations without a patch fragment", () => {
    const replaceState = vi.fn();
    const outcome = takeLinkFromLocation(
      { href: "https://lab.example/app#section", hash: "#section" },
      { replaceState },
    );
    expect(outcome).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("still returns the patch when replaceState is blocked", () => {
    const link = shareLink(graph, undefined, "https://lab.example/app");
    const hash = link.slice(link.indexOf("#"));
    const outcome = takeLinkFromLocation(
      { href: `https://lab.example/app${hash}`, hash },
      {
        replaceState: () => {
          throw new Error("blocked");
        },
      },
    );
    expect(outcome?.ok).toBe(true);
  });
});

describe("share link size", () => {
  it("shrinks the default patch into a sendable link and round-trips it", () => {
    const link = shareLink(graph, { x: 10, y: 20, z: 1 }, "https://lab.example/app");
    const legacy = `https://lab.example/app#patch=${encodeURIComponent(
      JSON.stringify(toEnvelope(graph)),
    )}`;

    expect(link.length).toBeLessThan(legacy.length / 2.5);
    expect(link).toMatch(/#patch=lz:[A-Za-z0-9_-]+$/);

    const parsed = parseLink(link);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.stats).toEqual({ nodes: graph.nodes.length, edges: graph.edges.length });
      // Parameters survive compression bit-for-bit.
      expect(parsed.graph.nodes.map((node) => node.params)).toEqual(
        graph.nodes.map((node) => node.params),
      );
    }
  });
});

describe("selection clipboard", () => {
  const payload = copySelection(graph, ["flt", "dly"])!;

  it("writes a parseable selection payload through the injected writer", async () => {
    const writeClipboard = vi.fn(async () => true);
    const ok = await copySelectionText(payload, { writeClipboard });
    expect(ok).toBe(true);
    const [text] = writeClipboard.mock.calls[0] as unknown as [string];
    const parsed = parseSelection(text);
    expect(parsed?.nodes.map((node) => node.id)).toEqual(["flt", "dly"]);
    expect(parsed?.edges).toHaveLength(1);
  });

  it("reports failure when the navigator clipboard is denied", async () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      clipboard: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
    });
    expect(await copySelectionText(payload)).toBe(false);
  });
});
