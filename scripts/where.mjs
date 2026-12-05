/**
 * `npm run where <node type | parameter label>`
 *
 * Node specs are split by category — `generators.ts`, `sound.ts`, `timeAndKey.ts`,
 * `output.ts` — and they all look alike. Editing the wrong one fails silently: the
 * dev server hot-reloads, nothing changes, and you go looking for a rendering bug
 * that is really a wrong-file bug. This resolves a name to file and line.
 *
 * Reads the source text rather than importing it, so it needs no build step and
 * reports the line you actually need to open. Plain ESM on purpose: adding `tsx`
 * or `vite-node` for one dev helper is not worth a dependency.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const SPEC_DIR = path.join(process.cwd(), "src", "graph", "specs");

/**
 * @typedef {"type" | "title" | "label"} HitKind
 * @typedef {{ file: string, line: number, kind: HitKind, text: string, owner: string }} Hit
 */

/** @returns {string[]} */
function specFiles() {
  return readdirSync(SPEC_DIR)
    .filter((name) => name.endsWith(".ts"))
    .sort();
}

/** @returns {Hit[]} */
function scan() {
  /** @type {Hit[]} */
  const hits = [];
  for (const file of specFiles()) {
    const lines = readFileSync(path.join(SPEC_DIR, file), "utf8").split("\n");
    // Labels usually sit inline in a one-line param object, so they cannot be
    // anchored to the line start — and a bare label is useless without knowing
    // which node owns it. `owner` tracks the node type while walking the file.
    let owner = "";
    lines.forEach((text, index) => {
      const type = /^\s*type:\s*"([^"]+)"/.exec(text);
      if (type) {
        owner = type[1];
        hits.push({ file, line: index + 1, kind: "type", text: type[1], owner: "" });
      }
      const title = /^\s*title:\s*"([^"]+)"/.exec(text);
      if (title) {
        hits.push({ file, line: index + 1, kind: "title", text: title[1], owner });
      }
      const label = /\blabel:\s*"([^"]+)"/.exec(text);
      if (label) {
        hits.push({ file, line: index + 1, kind: "label", text: label[1], owner });
      }
    });
  }
  return hits;
}

const KIND_NAMES = { type: "узел", title: "заголовок", label: "параметр" };

/** @param {Hit} hit */
function describeHit(hit) {
  const where = `${hit.file}:${hit.line}`.padEnd(26);
  const owner = hit.owner ? `  → узел «${hit.owner}»` : "";
  return `${KIND_NAMES[hit.kind].padEnd(9)} ${hit.text.padEnd(20)} ${where}${owner}`;
}

function main() {
  const needle = process.argv.slice(2).join(" ").trim();
  const hits = scan();

  if (!needle) {
    // No argument: list the catalogue grouped by file, so you can see the split.
    console.log("Спецификации по файлам:\n");
    for (const file of specFiles()) {
      const types = hits.filter((h) => h.file === file && h.kind === "type").map((h) => h.text);
      console.log(`  ${file.padEnd(16)} ${types.length} узлов: ${types.join(", ")}`);
    }
    console.log("\nУточни: npm run where гармония");
    return 0;
  }

  const query = needle.toLowerCase();
  const found = hits.filter((hit) => hit.text.toLowerCase().includes(query));

  if (found.length === 0) {
    console.error(`Ничего не найдено по «${needle}».`);
    const types = hits.filter((h) => h.kind === "type").map((h) => h.text);
    console.error(`Известные типы: ${types.join(", ")}`);
    return 1;
  }

  for (const hit of found) console.log(describeHit(hit));

  if (found.length > 1) {
    const files = [...new Set(found.map((h) => h.file))];
    if (files.length > 1) {
      console.log(`\nСовпадения в ${files.length} файлах: ${files.join(", ")}`);
    }
  }
  return 0;
}

process.exitCode = main();
