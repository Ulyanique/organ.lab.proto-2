import { SPEC_LIST } from "../../src/graph/spec";
import { describe, expect, it } from "vitest";
import {
  buildCommands,
  clampIndex,
  filterCommands,
  matchScore,
  normalize,
  stepIndex,
  type Command,
} from "../../src/ui/lib/commands";
import { buildDefaultGraph, PRESETS } from "../../src/graph/presets";

const sources = {
  nodes: buildDefaultGraph().nodes,
  presets: PRESETS.map(({ id, name }) => ({ id, name })),
};

describe("normalize", () => {
  it("folds case, ё and repeated spaces", () => {
    expect(normalize("  НОЧНАЯ   СЛУЖБА ")).toBe("ночная служба");
    expect(normalize("Педаль Ёж")).toBe("педаль еж");
  });
});

describe("matchScore", () => {
  it("ranks prefix above word-prefix above substring", () => {
    const prefix = matchScore("фильтр", "фил")!;
    const word = matchScore("модуль фильтр", "фил")!;
    const inner = matchScore("префильтр", "фил")!;
    expect(prefix).toBeGreaterThan(word);
    expect(word).toBeGreaterThan(inner);
  });

  it("supports subsequence matching", () => {
    expect(matchScore("Ночная служба", "нсл")).not.toBeNull();
    expect(matchScore("Ночная служба", "zzz")).toBeNull();
  });

  it("treats an empty query as a neutral match", () => {
    expect(matchScore("что угодно", "")).toBe(0);
  });
});

describe("buildCommands", () => {
  it("builds patch, view, preset and node commands in that order", () => {
    const commands = buildCommands(sources);
    const kinds = commands.map((command) => command.kind);
    expect(kinds[0]).toBe("patch");
    expect(kinds).toContain("view");
    expect(kinds).toContain("preset");
    // One insert command per node type plus one "go to" entry per existing node.
    expect(kinds.filter((kind) => kind === "node").length).toBe(
      SPEC_LIST.length + sources.nodes.length,
    );
    expect(new Set(commands.map((command) => command.id)).size).toBe(commands.length);
  });

  it("separates inserting a node type from jumping to an existing instance", () => {
    const commands = buildCommands(sources);
    const add = commands.find((command) => command.id === "node-add:clock");
    const focus = commands.find((command) => command.id === "node-focus:clock");
    expect(add?.label).toBe("Добавить: Темп");
    expect(add?.hint).toContain("в патче");
    expect(focus?.label).toBe("Перейти: Темп");
    expect(focus?.hint).toMatch(/^#\d+ · -?\d+,-?\d+$/);
  });

  it("keeps one add command per type even for an empty patch", () => {
    const commands = buildCommands({ ...sources, nodes: [] });
    const adds = commands.filter((command) => command.id.startsWith("node-add:"));
    expect(adds).toHaveLength(SPEC_LIST.length);
    expect(commands.filter((command) => command.id.startsWith("node-focus:"))).toHaveLength(0);
    expect(adds.every((command) => !command.hint.includes("в патче"))).toBe(true);
  });

  it("marks delete, copy and duplicate as unavailable without a selection", () => {
    const blocked = ["selection:delete", "selection:copy", "selection:duplicate"];
    for (const id of blocked) {
      expect(buildCommands(sources, false).find((c) => c.id === id)?.keywords).toContain(
        "недоступно",
      );
      expect(buildCommands(sources, true).find((c) => c.id === id)?.keywords).not.toContain(
        "недоступно",
      );
    }
  });

  it("names the step that undo would revert", () => {
    const plain = buildCommands(sources).find((c) => c.id === "history:undo");
    expect(plain?.label).toBe("Отменить");
    expect(plain?.keywords).toContain("недоступно");

    const named = buildCommands(sources, {
      undoLabel: "Перемещено 3 узла",
      redoLabel: "Добавлен «Фильтр»",
    });
    expect(named.find((c) => c.id === "history:undo")?.label).toBe("Отменить: Перемещено 3 узла");
    expect(named.find((c) => c.id === "history:undo")?.keywords).not.toContain("недоступно");
    expect(named.find((c) => c.id === "history:redo")?.label).toBe("Повторить: Добавлен «Фильтр»");
  });

  it("still finds the undo command by its verb, not by its detail", () => {
    const commands = buildCommands(sources, { undoLabel: "Перемещено 3 узла" });
    expect(filterCommands(commands, "отменить")[0]?.id).toBe("history:undo");
  });

  it("gates paste on the clipboard, independently of the selection", () => {
    const paste = (flags: { hasSelection?: boolean; hasClipboard?: boolean }) =>
      buildCommands(sources, flags).find((c) => c.id === "selection:paste")?.keywords;
    expect(paste({ hasSelection: true })).toContain("недоступно");
    expect(paste({ hasClipboard: true })).not.toContain("недоступно");
  });

  it("keeps the boolean signature as hasSelection for existing callers", () => {
    const withFlag = buildCommands(sources, true).find((c) => c.id === "selection:copy");
    const withObject = buildCommands(sources, { hasSelection: true }).find(
      (c) => c.id === "selection:copy",
    );
    expect(withFlag).toEqual(withObject);
  });
});

describe("filterCommands", () => {
  const commands = buildCommands(sources);

  it("returns everything for an empty query", () => {
    expect(filterCommands(commands, "  ")).toHaveLength(commands.length);
  });

  it("prefers the existing instance over inserting a duplicate", () => {
    // The default patch already holds a filter, so "go to" outranks "add".
    expect(filterCommands(commands, "фильтр")[0]?.id).toBe("node-focus:flt");
    expect(filterCommands(commands, "добавить фильтр")[0]?.id).toBe("node-add:filter");
  });

  it("finds a node type by its latin id", () => {
    const ids = filterCommands(commands, "reverb").map((command) => command.id);
    expect(ids).toContain("node-focus:rev");
    expect(ids).toContain("node-add:reverb");
  });

  it("finds presets and actions", () => {
    expect(filterCommands(commands, "бездна")[0]?.id).toBe("preset:abyss");
    expect(filterCommands(commands, "экспорт")[0]?.id).toBe("patch:export");
    expect(filterCommands(commands, "дублировать")[0]?.id).toBe("selection:duplicate");
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterCommands(commands, "zzzz")).toEqual([]);
  });

  it("keeps the base order for equally scored matches", () => {
    const tie: Command[] = [
      { id: "a", kind: "view", label: "Вписать", hint: "F" },
      { id: "b", kind: "view", label: "Вписать всё", hint: "F" },
    ];
    expect(filterCommands(tie, "вписать").map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("index helpers", () => {
  it("steps and clamps without wrapping", () => {
    expect(stepIndex(0, -1, 3)).toBe(0);
    expect(stepIndex(2, 1, 3)).toBe(2);
    expect(stepIndex(1, 1, 3)).toBe(2);
    expect(stepIndex(0, 1, 0)).toBe(0);
    expect(clampIndex(5, 3)).toBe(2);
    expect(clampIndex(-2, 3)).toBe(0);
    expect(clampIndex(1, 0)).toBe(0);
  });
});
