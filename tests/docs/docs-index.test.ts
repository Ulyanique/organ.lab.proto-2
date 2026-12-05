import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const docsDir = path.join(root, "docs");
const indexPath = path.join(docsDir, "README.md");
const index = readFileSync(indexPath, "utf8");

/** Every relative link in the index, resolved against `docs/README.md`. */
function linksInIndex(): { text: string; target: string; absolute: string }[] {
  const links: { text: string; target: string; absolute: string }[] = [];
  const pattern = /\[([^\]]+)\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(index)) !== null) {
    const [, text, target] = match;
    if (!target || target.startsWith("http") || target.startsWith("#")) continue;
    links.push({ text: text ?? "", target, absolute: path.resolve(docsDir, target) });
  }
  return links;
}

function markdownFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return markdownFiles(full);
    return entry.name.endsWith(".md") ? [full] : [];
  });
}

describe("docs/README.md", () => {
  it("exists and links to every document it points at", () => {
    expect(existsSync(indexPath)).toBe(true);
    const links = linksInIndex();
    expect(links.length).toBeGreaterThan(10);
    const missing = links.filter((link) => !existsSync(link.absolute));
    expect(missing.map((link) => link.target)).toEqual([]);
  });

  it("lists every exchange note, so a new one cannot be forgotten", () => {
    const notes = readdirSync(path.join(docsDir, "exchange")).filter((name) =>
      name.endsWith(".md"),
    );
    expect(notes.length).toBeGreaterThan(0);
    const unlisted = notes.filter((name) => !index.includes(name));
    expect(unlisted).toEqual([]);
  });

  it("lists every ADR", () => {
    const adrs = readdirSync(path.join(docsDir, "adr")).filter((name) => name.endsWith(".md"));
    expect(adrs.length).toBeGreaterThan(0);
    expect(adrs.filter((name) => !index.includes(name))).toEqual([]);
  });

  it("names the top-level documents a reader needs first", () => {
    for (const name of [
      "README.md",
      "AGENTS.md",
      "CONTRIBUTING.md",
      "ROADMAP.md",
      "CHANGELOG.md",
    ]) {
      expect(index).toContain(`../${name}`);
    }
  });

  it("covers every markdown file under docs/ except itself", () => {
    const all = markdownFiles(docsDir)
      .map((file) => path.relative(docsDir, file))
      .filter((relative) => relative !== "README.md");
    const uncovered = all.filter(
      (relative) => !index.includes(relative) && !index.includes(`./${path.dirname(relative)}/`),
    );
    expect(uncovered).toEqual([]);
  });

  it("has no dangling relative links in any document", () => {
    // A renamed note must not leave a stale cross-reference behind: the index test
    // above only covers links *from* docs/README.md.
    const documents = markdownFiles(docsDir);
    const broken: string[] = [];
    for (const file of documents) {
      const text = readFileSync(file, "utf8");
      const pattern = /\]\((?![a-z]+:|#)([^)#]+)(#[^)]*)?\)/gi;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const target = match[1];
        if (!target) continue;
        const resolved = path.resolve(path.dirname(file), target);
        if (!existsSync(resolved)) {
          broken.push(`${path.relative(root, file)} → ${target}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it("keeps exchange-note naming honest", () => {
    // LABS `EXCHANGE.md`: `<project>-<topic>-<date>.md`, date last.
    const notes = readdirSync(path.join(docsDir, "exchange")).filter((name) =>
      name.endsWith(".md"),
    );
    for (const note of notes) {
      expect(note).toMatch(/^[a-z0-9.-]+-\d{4}-\d{2}-\d{2}\.md$/);
      // The ecosystem token is `organ-proto-N`, matching the Drive copies and
      // organ.lab.proto-1 — not the repository name.
      expect(note).toMatch(/^organ-proto-\d-/);
    }
  });
});
