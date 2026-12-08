/**
 * Headless Web Audio smoke/soak test. It checks the browser-rendered signal and
 * audio clock, not the sound card or subjective listening quality.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress } from "node:zlib";
import { createWriteStream } from "node:fs";
import { createServer } from "vite";
import { chromium as playwright } from "playwright-core";

const duration = Number(process.env.AUDIO_SOAK_SECONDS ?? 20);
if (!Number.isFinite(duration) || duration < 5)
  throw new Error("AUDIO_SOAK_SECONDS must be at least 5");
const cache = resolve(".cache", "browser-audio-chromium-141");
mkdirSync(cache, { recursive: true });
process.env.TMPDIR = cache;
const { default: chromium } = await import("@sparticuz/chromium");
const require = createRequire(import.meta.url);
const bin = resolve(dirname(require.resolve("@sparticuz/chromium")), "../../bin");
// Sparticuz unpacks its bundled NSS libraries automatically on Lambda, but not
// on Debian-based sandboxes. Unpack the same bundled archive there if needed.
if (process.platform === "linux" && !existsSync(join(cache, "lib", "libnss3.so"))) {
  const tar = join(cache, "al2023.tar");
  await pipeline(
    createReadStream(join(bin, "al2023.tar.br")),
    createBrotliDecompress(),
    createWriteStream(tar),
  );
  const extracted = spawnSync("tar", ["-xf", tar, "-C", cache], { encoding: "utf8" });
  if (extracted.status !== 0)
    throw new Error(`Could not unpack Chromium libraries: ${extracted.stderr}`);
}
const libraryPath = [join(cache, "lib"), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":");
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, hmr: false },
  logLevel: "error",
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  assert(address && typeof address !== "string");
  browser = await playwright.launch({
    executablePath: await chromium.executablePath(),
    args: chromium.args,
    env: { ...process.env, LD_LIBRARY_PATH: libraryPath },
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "networkidle" });
  // Reports are previewed locally and must not create an AudioContext or copy
  // anything until explicitly requested.
  await page.evaluate(() => {
    window.__reportCopies = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => window.__reportCopies.push(text) },
    });
  });
  const soundMenu = page.locator("summary").filter({ hasText: "Звук" });
  await soundMenu.click();
  await page.getByRole("button", { name: "Отчёт о звуке" }).click();
  let reportDialog = page.getByRole("dialog", { name: "Отчёт о звуке" });
  let reportText = await reportDialog.getByRole("textbox").inputValue();
  assert.match(reportText, /AudioContext: не создан/);
  assert.equal(await page.evaluate(() => window.__reportCopies.length), 0);
  assert.equal(
    await page.evaluate(async () => (await import("/src/audio/engine.ts")).engine.context),
    null,
  );
  await page.keyboard.press("Escape");
  await soundMenu.click();
  await page.getByRole("button", { name: "Крипта", exact: true }).click();
  await page.getByRole("button", { name: /Запуск/ }).click();
  await page.getByRole("button", { name: /Стоп/ }).waitFor();
  await soundMenu.click();
  await page.getByRole("button", { name: "Отчёт о звуке" }).click();
  reportDialog = page.getByRole("dialog", { name: "Отчёт о звуке" });
  reportText = await reportDialog.getByRole("textbox").inputValue();
  assert.match(reportText, /AudioContext: running/);
  assert.match(reportText, /Частота: \d+ Гц/);
  assert(!reportText.includes(page.url()), "report must not contain the page URL");
  assert(
    !reportText.includes(await page.evaluate(() => navigator.userAgent)),
    "report must not contain raw user agent",
  );
  assert.equal(await page.evaluate(() => window.__reportCopies.length), 0);
  await reportDialog.getByRole("button", { name: "Скопировать отчёт" }).click();
  assert.equal(await page.evaluate(() => window.__reportCopies[0]), reportText);
  await reportDialog.getByRole("button", { name: "Закрыть" }).click();
  await soundMenu.click();
  console.log("PASS: private audio report preview and explicit copy");

  // The control is per organ and changing it while playing must preserve output.
  const voices = page.getByRole("slider", { name: "Голоса органа" }).first();
  assert.equal(await voices.getAttribute("aria-valuenow"), "8");
  await voices.focus();
  await voices.press("ArrowRight");
  await voices.press("ArrowRight");
  assert.equal(await voices.getAttribute("aria-valuenow"), "10");
  await page.waitForFunction(() => {
    const doc = JSON.parse(localStorage.getItem("organum-infinitum:v2"));
    return doc?.graph.nodes.find((node) => node.type === "organ")?.params.polyphony === 10;
  });
  const storedVoices = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("organum-infinitum:v2"));
    return doc.graph.nodes.find((node) => node.type === "organ").params.polyphony;
  });
  assert.equal(storedVoices, 10, "polyphony must be saved with the patch");
  await voices.press("ArrowLeft");
  await voices.press("ArrowLeft");
  assert.equal(await voices.getAttribute("aria-valuenow"), "8");
  await page.waitForTimeout(1000);
  const scheduler = await page.getByText(/^Планировщик:/).textContent();
  assert.match(scheduler, /\d+ мс/, "scheduler delay should be displayed while running");
  assert.equal(
    typeof (await page.evaluate(
      async () => (await import("/src/audio/engine.ts")).engine.status().schedulerWarning,
    )),
    "boolean",
  );
  assert(
    (
      await page.evaluate(async () =>
        (await import("/src/audio/engine.ts")).engine.outputDiagnostics(),
      )
    ).output > 0.0001,
    "output is silent after changing polyphony",
  );
  // Adding nodes remains possible without a permanent sidebar.
  const before = await page.locator("[data-node-id]").count();
  const existingIds = await page
    .locator("[data-node-id]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node-id")));
  const canvasBox = await page.locator("[data-bg]").boundingBox();
  assert(canvasBox, "canvas must be visible");
  await page.locator("[data-bg]").click({ button: "right", position: { x: 15, y: 15 } });
  const search = page.getByRole("searchbox", { name: "Поиск узлов" });
  await search.fill("filter");
  assert.equal(await page.getByRole("menuitem", { name: "Фильтр", exact: true }).count(), 1);
  assert.equal(await page.getByRole("menuitem", { name: "Орган", exact: true }).count(), 0);
  await search.press("Enter");
  assert.equal(await page.locator("[data-node-id]").count(), before + 1);
  const newId = (
    await page
      .locator("[data-node-id]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node-id")))
  ).find((id) => !existingIds.includes(id));
  assert(newId);
  const placed = await page.locator(`[data-node-id="${newId}"]`).boundingBox();
  assert(
    placed &&
      Math.abs(placed.x - (canvasBox.x + 15)) < 8 &&
      Math.abs(placed.y - (canvasBox.y + 15)) < 8,
    "node should appear at the canvas menu anchor",
  );
  await page.locator("[data-bg]").click({ button: "right", position: { x: 15, y: 200 } });
  await page.getByRole("searchbox", { name: "Поиск узлов" }).fill("spectrogram");
  await page.getByRole("searchbox", { name: "Поиск узлов" }).press("Enter");
  const spectrogram = page
    .locator("[data-node-id]")
    .filter({ has: page.locator('[data-visualization="spectrogram"]') });
  assert.equal(await spectrogram.count(), 1);
  assert.equal(await spectrogram.getByText("Подключите звук ко входу").count(), 1);
  const speed = spectrogram.getByRole("slider", { name: "Скорость спектрограммы" });
  await speed.focus();
  await speed.press("ArrowRight");
  assert.equal(await speed.getAttribute("aria-valuenow"), "35");
  await spectrogram.getByRole("button", { name: /Развернуть/ }).click();
  assert.equal(await page.getByRole("dialog", { name: "Спектрограмма" }).count(), 1);
  assert.equal(
    await page
      .getByRole("dialog")
      .getByRole("slider", { name: "Скорость спектрограммы" })
      .getAttribute("aria-valuenow"),
    "35",
  );
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  // Connect each visualizer as a separate tap.
  for (const [mode, name, y] of [
    ["spectrogram", null, 200],
    ["spectrum", "Спектр", 400],
    ["waveform", "Осциллограф", 600],
  ]) {
    if (name) {
      await page.locator("[data-bg]").click({ button: "right", position: { x: 15, y } });
      await page.getByRole("menuitem", { name, exact: true }).click();
    }
    const node = page
      .locator("[data-node-id]")
      .filter({ has: page.locator(`[data-visualization="${mode}"]`) })
      .filter({ has: page.getByText("Подключите звук ко входу") });
    assert.equal(await node.count(), 1);
    const id = await node.getAttribute("data-node-id");
    const source = page.locator('[data-node-id="flt"] [data-direction="out"]').first();
    const target = node.locator('[data-direction="in"]').first();
    const a = await source.boundingBox();
    const b = await target.boundingBox();
    assert(a && b, "visualizer ports must be on screen");
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
    await page
      .locator(`[data-node-id="${id}"]`)
      .getByText("Подключите звук ко входу")
      .waitFor({ state: "detached" });
  }
  // Freeze and clear actual pixel history, including across the expanded view.
  const spectrogramId = await spectrogram.getAttribute("data-node-id");
  const spectrogramNode = page.locator(`[data-node-id="${spectrogramId}"]`);
  await page.waitForTimeout(900);
  const inline = spectrogramNode.locator('canvas[data-visualization="spectrogram"]');
  const changedPixels = (canvas) => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== 16 || pixels[i + 1] !== 16 || pixels[i + 2] !== 22) count++;
    }
    return count;
  };
  assert((await inline.evaluate(changedPixels)) > 20, "spectrogram must have drawn history");
  const pauseButton = spectrogramNode.getByRole("button", { name: "Пауза спектрограммы" });
  await pauseButton.focus();
  await pauseButton.press("Space");
  assert.equal(await pauseButton.getAttribute("aria-pressed"), "true");
  assert.equal(
    await page.getByRole("button", { name: /Стоп/ }).count(),
    1,
    "space on pause must not stop audio",
  );
  await page.waitForTimeout(120);
  const frozen = await inline.evaluate((canvas) => canvas.toDataURL());
  await page.waitForTimeout(350);
  assert.equal(
    await inline.evaluate((canvas) => canvas.toDataURL()),
    frozen,
    "paused image must not advance",
  );
  await spectrogramNode.getByRole("button", { name: /Развернуть/ }).click();
  const dialog = page.getByRole("dialog", { name: "Спектрограмма" });
  const largeCanvas = dialog.locator("canvas");
  await page.waitForTimeout(150);
  assert(
    (await largeCanvas.evaluate(changedPixels)) > 20,
    "history must survive expanding while paused",
  );
  await dialog.getByRole("button", { name: "Очистить спектрограмму" }).click();
  await page.waitForTimeout(150);
  assert.equal(await largeCanvas.evaluate(changedPixels), 0, "clear must remove frozen history");
  await dialog.getByRole("button", { name: "Пауза спектрограммы" }).click();
  await page.waitForTimeout(400);
  assert((await largeCanvas.evaluate(changedPixels)) > 20, "history must resume after unpausing");
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await page.waitForTimeout(150);
  assert(
    (await spectrogramNode.locator("canvas").evaluate(changedPixels)) > 20,
    "history must survive closing",
  );
  console.log("PASS: three connected visualizers, scales, speed, freeze and clear");
  const outputCanvas = page
    .locator("[data-node-id]")
    .filter({ hasText: "Выход" })
    .locator("canvas");
  assert.equal(await outputCanvas.count(), 1);
  assert(
    await outputCanvas.evaluate((canvas) => canvas.width > 0 && canvas.height > 0),
    "output canvas must have dimensions",
  );
  const visibleTrace = await outputCanvas.evaluate((canvas) => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let bright = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 180 && pixels[i + 1] > 180) bright++;
    return bright;
  });
  assert(visibleTrace > 10, "output spectrum must draw a visible trace");
  assert.match(await page.getByText(/^Голосов:/).textContent(), /Голосов: \d+/);
  console.log("PASS: polyphony, status, canvas menu and expanded visualization");

  // Long-task observations are independent of scheduler telemetry and scoped to
  // slider interaction vs steady-state playback. They have no stack attribution.
  await page.evaluate(() => {
    window.__resizeTasks = [];
    window.__resizeObserver = new PerformanceObserver((list) => {
      window.__resizeTasks.push(
        ...list.getEntries().map((entry) => ({ start: entry.startTime, duration: entry.duration })),
      );
    });
    window.__resizeObserver.observe({ type: "longtask", buffered: false });
    window.__resizeMark = performance.now();
  });
  // Reproduce the reported configuration: both organs at 16 voices and 1 s attack.
  const allVoices = page.getByRole("slider", { name: "Голоса органа" });
  const attacks = page.getByRole("slider", { name: "Атака" });
  assert.equal(await allVoices.count(), 2);
  assert.equal(await attacks.count(), 2);
  for (let i = 0; i < 2; i++) {
    const slider = allVoices.nth(i);
    await slider.focus();
    while (Number(await slider.getAttribute("aria-valuenow")) < 16)
      await slider.press("ArrowRight");
    assert.equal(await slider.getAttribute("aria-valuenow"), "16");
    // Set via the same keyboard interface as a user, preserving the slider's range.
    const attack = attacks.nth(i);
    await attack.focus();
    await attack.press("Home");
    while (Number(await attack.getAttribute("aria-valuenow")) < 1) await attack.press("ArrowRight");
    assert(Math.abs(Number(await attack.getAttribute("aria-valuenow")) - 1) <= 0.11);
  }
  const resize16End = await page.evaluate(() => performance.now());
  const stressPeaks = [];
  const stressTimes = [];
  const stressWall = Date.now();
  for (let i = 0; i < duration; i++) {
    await page.waitForTimeout(1000);
    const sample = await page.evaluate(async () => {
      const engine = (await import("/src/audio/engine.ts")).engine;
      return {
        ...engine.outputDiagnostics(),
        time: engine.context.currentTime,
        status: engine.status(),
      };
    });
    stressPeaks.push(sample.output);
    stressTimes.push(sample.time);
  }
  console.log(
    `16+16 voices: nonzero ${stressPeaks.filter((peak) => peak > 0.0001).length}/${duration}, audio clock ${(stressTimes.at(-1) - stressTimes[0]).toFixed(1)}s / ${((Date.now() - stressWall) / 1000 - 1).toFixed(1)}s`,
  );
  assert(
    stressPeaks.filter((peak) => peak > 0.0001).length >= Math.ceil(duration * 0.7),
    "output frequently silent with both organs at 16 voices",
  );

  const steady16End = await page.evaluate(() => performance.now());
  for (let i = 0; i < 2; i++) {
    await allVoices.nth(i).focus();
    while (Number(await allVoices.nth(i).getAttribute("aria-valuenow")) < 24)
      await allVoices.nth(i).press("ArrowRight");
    assert.equal(await allVoices.nth(i).getAttribute("aria-valuenow"), "24");
  }
  const resize24End = await page.evaluate(() => performance.now());
  let maximumNonzero = 0;
  const stressStart = Date.now();
  const contextStart = await page.evaluate(
    async () => (await import("/src/audio/engine.ts")).engine.context.currentTime,
  );
  let schedulerMax = 0;
  for (let i = 0; i < duration; i++) {
    await page.waitForTimeout(1000);
    const sample = await page.evaluate(async () => {
      const engine = (await import("/src/audio/engine.ts")).engine;
      return { output: engine.outputDiagnostics().output, delay: engine.status().schedulerDelayMs };
    });
    if (sample.output > 0.0001) maximumNonzero++;
    schedulerMax = Math.max(schedulerMax, sample.delay ?? 0);
  }
  const contextEnd = await page.evaluate(
    async () => (await import("/src/audio/engine.ts")).engine.context.currentTime,
  );
  console.log(
    `24+24 voices with 3 visualizers: nonzero ${maximumNonzero}/${duration}, audio ${(contextEnd - contextStart).toFixed(1)}s / ${((Date.now() - stressStart) / 1000).toFixed(1)}s, max reported scheduler delay ${schedulerMax} ms`,
  );
  assert(
    maximumNonzero >= Math.ceil(duration * 0.7),
    "output frequently silent at maximum polyphony",
  );

  const longTasks = await page.evaluate(
    ({ resize16End, steady16End, resize24End }) => {
      const start = window.__resizeMark;
      const end = performance.now();
      const bins = [
        ["resize 8→16", start, resize16End],
        ["steady 16", resize16End, steady16End],
        ["resize 16→24", steady16End, resize24End],
        ["steady 24", resize24End, end],
      ];
      window.__resizeObserver.disconnect();
      return bins.map(([name, from, to]) => {
        const entries = window.__resizeTasks.filter(
          (entry) => entry.start >= from && entry.start < to,
        );
        return `${name}: ${entries.length} long tasks, max ${Math.max(0, ...entries.map((entry) => entry.duration)).toFixed(0)} ms`;
      });
    },
    { resize16End, steady16End, resize24End },
  );
  console.log(`Main-thread long tasks: ${longTasks.join("; ")}`);

  const resize = await page.evaluate(async () => {
    const engine = (await import("/src/audio/engine.ts")).engine;
    const graph = (await import("/src/graph/presets.ts")).buildDefaultGraph();
    engine.setGraph(graph);
    const expanded = {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.type === "organ" ? { ...node, params: { ...node.params, polyphony: 24 } } : node,
      ),
    };
    const before = performance.now();
    engine.setGraph(expanded);
    const synchronousMs = performance.now() - before;
    const counts = () => [
      engine.runtime.units.get("orgL").voices.length,
      engine.runtime.units.get("orgH").voices.length,
    ];
    const initial = counts();
    const deadline = performance.now() + 5000;
    while (counts().some((value) => value !== 24) && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return { synchronousMs, initial, final: counts(), elapsedMs: performance.now() - before };
  });
  console.log(
    `Graph update 8→24 on both organs: sync ${resize.synchronousMs.toFixed(1)} ms, warm-up ${resize.elapsedMs.toFixed(1)} ms, pools ${resize.initial} → ${resize.final}`,
  );
  assert.deepEqual(resize.final, [24, 24], "both voice pools must reach the requested limit");
  assert(
    resize.initial.every((count) => count === 8),
    "spare voices should not be created synchronously",
  );

  for (const name of ["Крипта", "Ночная служба", "Бездна"]) {
    await page.getByRole("button", { name, exact: true }).click();
    // The context is imported from the running app, not a mocked AudioContext.
    const start = await page.evaluate(
      async () => (await import("/src/audio/engine.ts")).engine.context.currentTime,
    );
    const wallStart = Date.now();
    const peaks = [];
    const states = [];
    for (let i = 0; i < duration; i++) {
      await page.waitForTimeout(1000);
      const sample = await page.evaluate(async () => {
        const engine = (await import("/src/audio/engine.ts")).engine;
        return { ...engine.outputDiagnostics(), time: engine.context.currentTime };
      });
      peaks.push(sample.output);
      states.push(sample.state);
    }
    const end = await page.evaluate(
      async () => (await import("/src/audio/engine.ts")).engine.context.currentTime,
    );
    const wallSeconds = (Date.now() - wallStart) / 1000;
    const audibleSamples = peaks.filter((peak) => peak > 0.0001).length;
    console.log(
      `${name}: clock ${(end - start).toFixed(1)}s / ${wallSeconds.toFixed(1)}s, nonzero ${audibleSamples}/${peaks.length}, peak ${Math.max(...peaks).toFixed(4)}`,
    );
    assert(
      states.every((state) => state === "running"),
      `${name}: audio context stopped`,
    );
    assert(end - start > wallSeconds * 0.7, `${name}: audio clock is not keeping up`);
    assert(audibleSamples >= peaks.length * 0.5, `${name}: output was mostly silent`);
  }
  // Select the reverse-dotted rhythm in a live patch, start a fresh melody
  // phrase, and inspect both the generated pattern and browser audio signal.
  await page.evaluate(async () => {
    const engine = (await import("/src/audio/engine.ts")).engine;
    const graph = (await import("/src/graph/presets.ts")).DEFAULT_PRESET.build();
    for (const node of graph.nodes) {
      if (node.type === "melody") node.params = { ...node.params, rhythm: 3, phraseGaps: 0 };
    }
    engine.setGraph(graph);
    engine.runtime.units.get("mel").reset();
  });
  await page.waitForTimeout(5000);
  const reverseDotted = await page.evaluate(async () => {
    const engine = (await import("/src/audio/engine.ts")).engine;
    const melody = engine.runtime.units.get("mel");
    return {
      diagnostics: engine.outputDiagnostics(),
      durations: melody.motifs.at(-1)?.steps.map((step) => step.duration),
    };
  });
  assert(reverseDotted.durations?.length >= 3, "reverse-dotted melody phrase was not generated");
  assert.equal(reverseDotted.durations[1], reverseDotted.durations[0] * 3);
  assert.equal(reverseDotted.durations.at(-1), reverseDotted.durations[0] * 4);
  assert.equal(reverseDotted.diagnostics.state, "running");
  assert(reverseDotted.diagnostics.output > 0.0001, "reverse-dotted patch produced no output");
  console.log("PASS: reverse-dotted melody phrase and browser output");
  // Exercise couplers on held notes, then disable and re-enable them while
  // playback continues. The patch stays otherwise identical across updates.
  for (const enabled of [1, 0, 1, 0]) {
    await page.evaluate(async (value) => {
      const engine = (await import("/src/audio/engine.ts")).engine;
      const graph = (await import("/src/graph/presets.ts")).DEFAULT_PRESET.build();
      for (const node of graph.nodes) {
        if (node.type === "organ")
          node.params = { ...node.params, coupler4: value, coupler16: value };
      }
      engine.setGraph(graph);
    }, enabled);
    await page.waitForTimeout(3000);
    const reading = await page.evaluate(async () =>
      (await import("/src/audio/engine.ts")).engine.outputDiagnostics(),
    );
    assert.equal(reading.state, "running", `couplers ${enabled}: context stopped`);
    assert(reading.output > 0.0001, `couplers ${enabled}: output is silent`);
  }
  console.log("PASS: enabling, disabling and re-enabling couplers during playback");
  await page.getByRole("button", { name: /Стоп/ }).click();
  await page.waitForTimeout(2600);
  await page.getByRole("button", { name: /Запуск/ }).click();
  await page.waitForTimeout(4000);
  const restart = await page.evaluate(async () =>
    (await import("/src/audio/engine.ts")).engine.outputDiagnostics(),
  );
  assert.equal(restart.state, "running");
  assert(restart.output > 0.0001, "no signal after stop and restart");
  assert.deepEqual(errors, [], `Browser errors: ${errors.join("; ")}`);
  console.log(`PASS: Chromium ${browser.version()}, all presets and restart`);
} finally {
  await browser?.close();
  await server.close();
}
