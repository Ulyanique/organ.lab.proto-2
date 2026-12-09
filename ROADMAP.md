# Roadmap

Organum Infinitum ships as a playable prototype (v1.0). This roadmap turns it into a
maintainable platform. Items are grouped by horizon, not by date — we ship when the
quality gate is green.

Legend: `[x]` done · `[ ]` planned · `[~]` in progress

---

## v1.0 — Modernisation baseline (shipped)

- [x] Layered architecture: `core → graph → audio → ui/app`.
- [x] Pure, immutable graph mutations with a reducer (`src/graph/actions.ts`).
- [x] Zod-validated, versioned persistence with legacy migration.
- [x] Seeded RNG for reproducible generative music.
- [x] Engine split into reconcile / clock / generators / units; `UnitHost` contract.
- [x] Worker-driven look-ahead scheduler with `setInterval` fallback.
- [x] 144 tests across core, graph, audio, UI and integration; ~92% statement coverage.
- [x] Strict TypeScript + typed ESLint flat config + Prettier.
- [x] Changesets + SemVer + generated CHANGELOG.
- [x] CI: typecheck, lint, coverage, build on every PR.

---

## v1.1 — Editing ergonomics

- [x] **Undo/redo UI** — ↶ / ↷ buttons with real `disabled` state and tooltips naming the
      step («Отменить: Перемещено 3 узла»), plus a history popover listing recent undo and
      redo steps. Labels are derived by diffing consecutive graphs
      (`src/ui/lib/history.ts`), so presets and imports read sensibly and the reducer stays
      bookkeeping-free.
- [x] **Multi-select and box selection** on the canvas — click/shift-click, marquee,
      group drag, arrow-key nudge, Delete, Ctrl+A; every gesture is one undo step.
- [x] **Minimap** for large patches — click/drag to recentre the camera.
- [x] **Node copy/paste and duplication** — `Ctrl/Cmd+C` / `Ctrl/Cmd+V` / `Ctrl/Cmd+D`
      and palette commands; deep-copies parameters, carries only the cables with both ends
      inside the selection, pastes with fresh ids one grid step diagonally as a single undo
      step (`src/graph/clipboard.ts`, `labs.patch/1#selection` payload so fragments can
      travel between tabs through the system clipboard).
- [x] **Collision-light snapping grid** — every drag and every palette-placed node lands on
      an 8 px grid (`SNAP_STEP`, `snapPoint` in `src/ui/lib/viewport.ts`), anchored on the
      grabbed node so a group keeps its internal offsets.
- [x] **Command palette** (`Ctrl/Cmd+K`) — add a node, jump to an existing one, load a
      preset, run patch/view/selection actions; scored fuzzy search over Cyrillic and
      Latin ids, arrow-key navigation, `Enter` to run (`src/ui/lib/commands.ts`).

## v1.2 — Patch interchange

- [x] **Export / import `.organum.json`** — `labs.patch/1` envelope, zod-validated,
      golden fixtures shared with LABS neighbours (`tests/fixtures/labs-patch-golden.ts`).
- [x] **Share links** via URL fragment (`#patch=…`), parsed through the same validator
      and stripped from the address bar after import.
- [x] **Compress share links** — `lz:` fragment: byte-level LZSS (12-bit offset, 4-bit
      length, 4 KB window) over UTF-8 JSON, then base64url. The default patch goes from
      4 689 to 1 505 characters (**3.1×**), a 600-node patch from ~120 k to ~12 k. Sync and
      dependency-free on purpose: the session reads a link during `useState` init, where an
      async `CompressionStream` cannot be awaited. Old plain-JSON links still open
      (`src/graph/lz.ts`, reader path in `parseLink`).
- [x] **Patch library** in localStorage — named slots with schematic thumbnails, load /
      replace / rename / delete, 24-slot and 64 kB-per-slot caps so one runaway patch cannot
      break autosave. Slots are deliberate saves _beside_ the autosaved document, so opening
      a slot never means losing the current edit (`src/graph/library.ts`,
      `PatchLibrary.tsx`).
- [x] Schema migration framework (`v1 → v2 → …`) with fixture-based tests —
      `src/graph/migrations.ts` chains one pure step per version; a document is migrated _before_
      validation, an unknown future version is refused rather than guessed, and
      `tests/fixtures/migrations.ts` freezes a real document per shipped version so the suite
      walks the actual upgrade path. First real step shipped with it: **document v2 drops
      `view`**, the camera is device state and no longer travels inside a shared patch.

## v1.3 — Node ergonomics

- [x] **Slider layout fix** — label row and rail row are separate boxes; the rail no longer
      crosses the text (`tests/ui/layout.test.tsx` guards the structure, and the guard was
      verified by re-introducing the old markup and watching it fail).
- [x] **Legible 10 px text** — labels and port names above WCAG AA, values brighter than
      labels.
- [x] **`npm run where <узел|параметр>`** — resolves a name to file, line and owning node
      (`scripts/where.mjs`, plain ESM so it needs no extra dependency). Answers the mistake
      that prompted it: «Блуждание» is in `generators.ts`, not in `filter.ts`.
- [x] **Per-category spec smoke test** — every category file contributes nodes, every `type`
      is declared once, and each spec's category matches its file
      (`tests/graph/spec.test.ts`).

### v1.3.1 — Интерфейс под любой экран (LABS)

- [x] **Context menus** — right-click on canvas, node, cable and port; long-press on touch.
      Menus are pure data (`src/ui/lib/menu.ts`), so availability rules are unit-tested and the
      menu, the palette and the hotkeys all dispatch through one switch.
- [x] **Responsive + touch** — device traits from `matchMedia` (`useDevice`, `device.ts`): the
      rail becomes a drawer below 720 px, hit targets grow to 44 px for coarse pointers,
      pinch-zoom on the canvas, touch-specific hints, reduced motion respected.
- [x] **Stricter header** — redundant group labels removed; secondary controls move behind the
      palette on compact screens.

## v1.4 — Musical depth

### v1.4.1 — Физика органа (сделано)

- [x] **Трубы, а не гармоники** — один осциллятор на drawbar-ранг со своей фазой
      (`phasedWave`), расстройкой (`pipeDetune`) и кривой громкости (`drawbarGain`).
- [x] **Пул голосов** — настраиваемый предел 1–24 (по умолчанию 8), повторное использование
      прогретых голосов. Дополнительные голоса создаются постепенно либо по требованию
      ноты, если прогрев ещё не завершён; тихие голоса отключаются от render graph.
- [x] **Живые drawbar'ы** — вытягивание регистра слышно на зажатом аккорде.
- [x] **Темпераменты** — Веркмайстер III, Кирнбергер III, чистый и пифагорейский рядом с
      12-TET (`src/core/temperament.ts`). Таблицы сверены с опубликованными: Кирнбергер даёт
      **чистую терцию C–E 386.314 цента** (5:4) против 400 в равномерном строе. Отклонения
      считаются от A, а не от C — иначе строй уезжает на 11.7 цента.
- [x] **Швеллер** — общий гейн экспрессии перед всеми рангами; закрывается не до нуля
      (закрытый швеллер делает тихо, а не молчит).
- [x] **Модель меха** — компрессор как общее давление: плотный аккорд проседает, а makeup
      держит одиночную ноту на месте. `wind = 0` действительно выключает модель.
- [x] **Velocity больше не громкость** — форма чиффа, не уровень: у трубы одна громкость,
      её задаёт мех, а не сила удара по клавише. Разброс 1.56× вместо 5×.
- [x] **Копулы и мануалы** — «Копула 4′» и «Копула 16′» добавляют к каждой ноте второй и
      третий набор труб на октаву выше и ниже. Все регистры делят один конверт, паннер и
      чифф-цепочку. При первом включении копулы отсутствующие регистры создаются по
      требованию; последующие переключения используют готовые узлы, заглушая неактивные.

- [x] Pluggable **harmony models** (Markov, functional, ambient drones) behind a strategy
      interface. `HarmonyUnit` owns the engine loop; `nextChord` is delegated to a
      `HarmonyModel` strategy (`src/audio/generators/harmonyModels.ts`). Three models ship:
      Markov chain, functional (tonic/subdominant/dominant with cadences) and drone
      (long-held tonic or dominant pedal). Model is a choice parameter on the Harmony node,
      deterministic for a fixed seed.
- [ ] **Scale library** expansion + microtonal tuning tables.
- [ ] **Arpeggiator** and **counterpoint** generators.
- [ ] **Per-voice mix** inside the organ unit (per-division drawbars).
- [ ] **MIDI-out** for the scheduled notes (Web MIDI).

## v1.5 — Performance and audio quality

- [ ] Move impulse-response generation into an **AudioWorklet** (off the main thread).
- [x] **Voice pooling** for the organ: reuse prepared voices, with a configurable 1–24 limit and gradual spare-pool growth. A note may allocate a voice on demand before warm-up completes.
- [ ] **Adaptive scheduling**: widen look-ahead when the tab is under load.
- [ ] Benchmark harness (Vitest `bench`) for reconcile, generator ticks, IR generation.
- [ ] Offline render mode using `OfflineAudioContext` for deterministic exports.

## v1.6 — Platform

- [ ] **PWA**: installable, offline-first, cached app shell.
- [ ] **e2e tests** with Playwright covering patch editing and transport.
- [ ] i18n (RU/EN) with a typed message catalogue.
- [ ] Storybook (or Ladle) for UI primitives.
- [ ] Telemetry-free usage metrics via a local "session report" download.

---

## v1.7 — LABS interoperability

- [ ] **Agree the patch exchange envelope with `organ.lab.proto-1`** (`INTEROPERABILITY.md`
      in LABS): common `{format, version, graph, meta}` + sanitiser + migration, proven by
      golden fixtures both projects can open.
- [ ] **Align the RNG seed contract** with `labs-rng` (seed range, default test seed,
      adapters) without changing existing seeds.
- [ ] **Adopt `labs-export`** for file naming/download and `labs-visual` +
      `BROWSER-TESTING.md` for visual smoke instead of local scripts.
- [ ] **Give back**: publish the fake WebAudio harness and the look-ahead scheduler as
      candidate LABS packages; keep the coverage ratchet in `standards/quality`.
- [ ] Keep `docs/labs.md` adoption status honest per profile after every release, with
      evidence (commit, tests, checks).

## Engineering guardrails

These are standing commitments, reviewed every release:

1. **Coverage ratchet** — floor 90% statements/lines, 88% functions, 80% branches; it
   only rises (measured ~94/96/94/88).
2. **Zero `any`**, zero upward imports between layers.
3. **No new dependency** without a note in the PR explaining the alternative.
4. **Bundle budget**: ≤ 400 kB gzip for the single-file build.
5. **60 fps** with 30 nodes and 40 cables on a mid-range laptop.

## Open questions

- Do we want a second audio backend (e.g. Tone.js) behind the `UnitHost` interface, or
  stay on raw Web Audio?
- Should patch documents store a _seed_ so a "performance" can be replayed exactly?
- How do we version _presets_ independently of the app version?
