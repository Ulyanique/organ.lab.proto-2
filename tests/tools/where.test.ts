import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";

/**
 * `npm run where` is the answer to a real mistake: editing `filter.ts` to change
 * a Harmony parameter, because the specs are split by category and the wrong file
 * fails silently. The helper is only useful if it points at the *right* file, so
 * it gets tested like any other behaviour.
 */
const run = (args: string[] = []): { code: number; output: string } => {
  try {
    const output = execFileSync(process.execPath, [path.join("scripts", "where.mjs"), ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, output };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failure.status ?? 1, output: `${failure.stdout ?? ""}${failure.stderr ?? ""}` };
  }
};

describe("where helper", () => {
  it("lists the catalogue split by file when given no argument", () => {
    const { code, output } = run();
    expect(code).toBe(0);
    for (const file of ["generators.ts", "sound.ts", "timeAndKey.ts", "output.ts"]) {
      expect(output).toContain(file);
    }
    // The counts come from the files, so no magic numbers to drift.
    expect(output).toContain("harmony");
  });

  it("finds a node type in the file that owns it", () => {
    const { code, output } = run(["filter"]);
    expect(code).toBe(0);
    expect(output).toContain("sound.ts");
    expect(output).not.toContain("generators.ts");
  });

  it("answers the question that started this: where is a Harmony parameter", () => {
    // The parameter that was being edited in the wrong file.
    const { output } = run(["Блуждание"]);
    expect(output).toContain("generators.ts");
    expect(output).toContain("harmony");
  });

  it("matches case-insensitively and on partial words", () => {
    expect(run(["HARMONY"]).output).toContain("generators.ts");
    expect(run(["Пустые"]).output).toContain("Пустые квинты");
  });

  it("names every parameter's owning node, not just the file", () => {
    // A bare label without its node is useless when the label repeats.
    const { output } = run(["Длина"]);
    expect(output).toContain("→ узел «harmony»");
  });

  it("fails loudly with the known types instead of printing nothing", () => {
    const { code, output } = run(["нетакогопараметра"]);
    expect(code).toBe(1);
    expect(output).toContain("Ничего не найдено");
    expect(output).toContain("harmony");
  });

  it("reports the line you need to open, not just the file", () => {
    const { output } = run(["Блуждание"]);
    expect(output).toMatch(/generators\.ts:\d+/);
  });
});
