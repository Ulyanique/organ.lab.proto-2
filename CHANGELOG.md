# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Releases are prepared with [Changesets](https://github.com/changesets/changesets):
`npx changeset` while working, `npm run release` to version. Sections below `Unreleased`
are generated from those changesets.

## [Unreleased]

### Fixed

- **Sliders drew their rail through the label text.** The control was one 26 px box with the
  text row bottom-aligned, so the `bottom-6px` rail and its marker landed inside the glyph
  band — «Блуждание», «Напряжение» and «Пустые квинты» were physically crossed out. The row is
  now structural: label and value on their own line, rail on a separate 14 px track with a
  full-height hit target. Nodes reserve the new height (`SLIDER_H` = 14 text + 14 track) plus
  a `CONTROL_GAP`, so minimap, fit-to-view and click targets stay aligned with what is drawn.

### Changed

- **Control text is legible at 10 px.** Labels moved `#7b7b84` → `#a0a0aa` (4.63:1 → 7.49:1 on
  the node surface) and port names `#6e6e77` → `#9a9aa4` (3.84:1 → 6.96:1, which was below
  WCAG AA). Values are now visibly brighter than labels (`#e4e4ea`) so the eye finds the
  number before the name.

### Added

- **Swell box («Швеллер»)** — a shared expression gain in front of every rank, so it behaves like
  a box around the pipes rather than a per-note volume. It never fully closes: a shut swell is
  quiet, not a mute, and the transport would lie if it did.
- **Wind supply («Мех»)** — a compressor standing in for shared air pressure. A dense chord makes
  the wind chest sag; makeup gain keeps a solo note at the same level, so turning the model on
  changes how a *chord* sits, not how loud one note is. `wind = 0` raises the knee above the
  levels we produce, i.e. genuinely disables it.
- **Velocity no longer sets a pipe's loudness.** It shapes the chiff only: a firmer keypress opens
  the pallet faster. The sustained level is flattened to a 1.56× spread instead of the 5× a
  velocity-linear design would give. Presets carry their own swell and wind settings.
- **Pluggable harmony models.** The Harmony node gains a `Модель` choice: «Марковская цепь»
  (default), «Функциональная» (тоника / субдоминанта / доминанта с каденциями) и «Дрон»
  (долгий тонический или доминантовый педаль). The generator loop stays in `HarmonyUnit`;
  the next chord is chosen by a `HarmonyModel` strategy (`src/audio/generators/harmonyModels.ts`),
  so new models can be added without touching the engine. Every model is deterministic for a
  fixed seed.
- **Historical temperaments.** Five tunings — 12-TET, Werckmeister III, Kirnberger III, 5-limit
  just and Pythagorean — selectable per organ node (`Строй`). The tables are the published ones,
  verified in `tests/core/temperament.test.ts`, and the difference is measurable: Kirnberger
  gives a **pure 386.314-cent C–E third** (5:4 exactly) where equal temperament gives 400.
  Presets pick a tuning to match their character: «Крипта» and «Бездна» use Kirnberger.
  Deviations are anchored on **A**, not C, so the reference pitch stays put — without that
  subtraction the whole organ plays 11.7 cents flat of its own table. Switching tuning re-glides
  sounding pipes, so changing the stop mid-chord is audible and click-free.
- **`npm run where <узел|параметр>`** — node specs are split by category (`generators.ts`,
  `sound.ts`, `timeAndKey.ts`, `output.ts`) and editing the wrong one fails silently, which is
  exactly how a Harmony slider was hunted for in `filter.ts`. The helper reads the spec sources
  and prints file, line and owning node; with no argument it lists the catalogue grouped by
  file. Covered by `tests/tools/where.test.ts`.
- **Spec-catalogue smoke tests** — every category file contributes nodes, no `type` is declared
  twice, and each spec's category matches the file it lives in.
- **Document migration framework** (`src/graph/migrations.ts`). The stored document is now
  **version 2**: `view` left the document, because camera state is per-device and a shared
  patch should not move the recipient's viewport. Rather than bump a literal and hope, the
  version is backed by a chain of pure migration steps (`migrations[n]` turns version `n`
  into `n + 1`), applied **before** validation so an older document is reshaped while it is
  still allowed to be shapeless. Rules encoded and tested: unknown *future* version → refused
  (`unknown-major`) instead of guessed; unknown optional keys survive the round-trip; a
  throwing step is reported, never thrown at the app; `tests/fixtures/migrations.ts` freezes a
  real document per shipped version (bare graph → v1 → v2) and the suite walks them all, so
  adding a version without a fixture fails the build. The wire envelope stays `labs.patch/1`
  v1 — only the local document moved.
- **Patch library** — named slots in `localStorage` (`src/graph/library.ts`). Save the
  current patch under a name, then open, overwrite, rename or delete it from a popover in
  the header; each slot shows a schematic SVG thumbnail (`PatchThumbnail`), its node/cable
  count and a relative age. Slots are *deliberate* saves beside the autosaved document, so
  opening one never silently discards the work in progress. Bounded on purpose: 24 slots,
  64 kB per slot, names normalised and capped at 48 characters. Every read is validated —
  one corrupt slot is dropped and reported, the rest of the shelf survives; a full quota
  surfaces as an `alert` instead of a lost click. Storage is the same `KeyValueStorage`
  contract the autosave uses, so the whole layer is tested against an in-memory fake
  (`tests/fakes/storage.ts`) including quota failures.
- **`docs/README.md` — the documentation index**, and it is enforced: a new test
  (`tests/docs/docs-index.test.ts`) fails when a document is missing from the index, when a
  relative link dangles anywhere under `docs/`, or when an exchange note violates the LABS
  naming rule. Exchange notes were also **renamed to the canonical
  `<project>-<topic>-<date>.md`** — they had the date first, so they disagreed with
  `EXCHANGE.md` and with the Drive copies, which use the `organ-proto-2-…` token.
- **Compressed share links** (`src/graph/lz.ts`). The `#patch=` fragment now carries a
  `lz:` token instead of percent-encoded JSON: byte-level LZSS (4 KB window, 12-bit
  offset + 4-bit length, 8 tokens per flag byte) over UTF-8 JSON, base64url-encoded. The
  default patch shrinks from 4 689 to 1 505 characters (3.1×) and a 600-node patch from
  ~120 k to ~12 k, so links finally survive messengers and QR-code-sized limits. The
  codec is **synchronous and dependency-free** on purpose: a share link is read during
  `useState` initialisation, where the async `CompressionStream` cannot be awaited.
  Links written before this change still open — `parseLink` recognises both shapes.
- **Undo/redo UI** — ↶ / ↷ buttons in the header (`HistoryControls`) that disable
  themselves honestly and name their step in the tooltip and accessible name
  («Отменить: Перемещено 3 узла»), plus an `История` popover listing the nearest undo
  steps and the queued redo steps. Step labels come from `src/ui/lib/history.ts`, which
  diffs consecutive graphs (`Добавлен «Фильтр»`, `Вставлено 2 узла`, `Соединено: 1 кабель`,
  `Изменён параметр`, `Удалено 3 узла`), so preset switches and imports are described too
  and the reducer needs no bookkeeping. Russian plurals are handled (`1 узел / 2 узла /
  5 узлов`, with the 11–14 exception). The palette now offers `Отменить: <шаг>` as the
  first match for «отменить».
- **Copy / paste / duplicate for nodes** (`Ctrl/Cmd+C`, `Ctrl/Cmd+V`, `Ctrl/Cmd+D` plus
  palette commands). The pure model lives in `src/graph/clipboard.ts`: a selection is
  snapshotted with only the cables whose two ends are inside it, parameters are deep-copied
  (arrays included), and a paste rewrites ids and cables while keeping the block's internal
  layout and landing it on the 8 px grid. Payloads carry the `labs.patch/1#selection`
  marker, are zod-validated and rejected wholesale when foreign — so a fragment can also be
  carried between tabs through the system clipboard without trusting arbitrary text. The
  browser boundary stays in `src/app/patchTransfer.ts`. The payload contract is
  [proposed to the ecosystem](./docs/exchange/organ-proto-2-patch-fragments-2026-12-05.md)
  as the "patch fragment" section of `INTEROPERABILITY.md`.
- **Command palette** (`Ctrl/Cmd+K`, `src/ui/components/CommandPalette.tsx`) with a pure,
  independently tested model in `src/ui/lib/commands.ts`: 11 node types, 3 presets, the
  patch interchange actions, camera/selection/history actions and one «Перейти» entry per
  node already in the patch. Search is accent-, case- and layout-tolerant (Cyrillic and
  Latin ids, ё→е, subsequence fallback), ranked prefix → word-prefix → substring →
  subsequence; implements the ARIA combobox + listbox pattern (no focus trap needed, the
  input is the only focusable control).
- **Grid snapping** — `SNAP_STEP = 8`, `snap()` / `snapPoint()` in
  `src/ui/lib/viewport.ts`; node drags are anchored on the grabbed node so a multi-node
  drag keeps relative offsets, and palette-placed nodes land on the grid.
- **Multi-selection on the canvas** — click / shift-click / marquee (`Shift`+drag or a
  plain click-drag on the empty canvas), group dragging, arrow-key nudging
  (`Shift` = 24 px) and bulk delete (`Delete`, `Ctrl/Cmd+A`). Each gesture lands as a
  single undo step via the new `node/moveMany` / `node/removeMany` actions.
- **Minimap** (`src/ui/components/Minimap.tsx`) with the camera rectangle; click or drag
  inside it to recentre. Selection is pruned automatically after delete, undo, import
  and preset switches.
- **Patch interchange (`labs.patch/1`)** — a versioned, zod-validated exchange envelope
  (`src/graph/interchange.ts`) shared with LABS neighbours, with golden fixtures in
  `tests/fixtures/labs-patch-golden.ts`. Export `.organum.json`, import someone else's
  patch, and share a patch through a `#patch=…` link that wins over the autosaved patch
  and is stripped from the URL after loading.
- **Обмен** controls in the header (Экспорт / Ссылка / Импорт) with accessible status
  feedback in the bottom bar; imports report how many nodes and cables survived
  validation.
- **LABS ecosystem membership** documented as a project agreement:
  [`docs/labs.md`](./docs/labs.md) (adoption plan, contributions, honest per-profile
  status), [`docs/adr/0004-labs-ecosystem.md`](./docs/adr/0004-labs-ecosystem.md)
  (decision record) and the first exchange note
  [`docs/exchange/organ-proto-2-labs-onboarding-2026-12-05.md`](./docs/exchange/organ-proto-2-labs-onboarding-2026-12-05.md),
  mirrored into the Drive canon `arena.ai/LABS`.
- **Experience exchange with `organ.lab.proto-1`** and a reuse-first policy for shared
  mechanics (RNG contract, patch exchange, UI tokens, export, visual checks); ecosystem
  improvement proposals are welcome and tracked as exchange notes.
- **`AGENTS.md` §13 "LABS ecosystem"** plus a "definition of done" checklist for
  ecosystem-facing changes.

- **`CONTRIBUTING.md`, `SECURITY.md`**, PR and issue templates — repository hygiene at
  parity with `organ.lab.proto-1`.
- **Kopulas («Копула 4′» и «Копула 16′»)** — каждый орган получает дополнительные наборы
  труб на октаву выше (4′) и ниже (16′), работающие на тех же регистрах, что и основной
  голос. Все регистры делят один конверт,паннер и чифф-цепочку, неактивные копулы молчат
  (gain → 0), переключение — чистая гайн-автоматизация без аллокаций на аудио-пути.
  Измерено: 0 новых аудиоузлов на 64 нотах даже с обеими копулами.

### Changed

- **`npm run verify` now includes `format:check`**, so the local gate matches CI
  exactly instead of drifting from it.
- **CI pipeline relocated to `.github/workflows-updates/ci.yml`** (was
  `docs/ci/github-actions.yml`). The workflow is now stored outside `.github/workflows/`
  on purpose and is activated manually by the repository owner; `docs/ci/README.md`
  documents the rule, the reason (automation token lacks `workflows` permission) and the
  activation steps.
- `README.md` gained an "Ecosystem: LABS" section; `ROADMAP.md` gained v1.6 —
  LABS interoperability.

## [1.0.0] — 2026-12-05

The first versioned release: the prototype is now a maintainable, tested platform.

### Added

- **Layered architecture** (`core → graph → audio → ui/app`) with one-way imports and a
  documented contract in `AGENTS.md`.
- **Pure domain core**: `core/math`, `core/random` (seeded RNG), `core/music`
  (pitch/scale/chord theory, `Transport`), `core/id`, `core/schema` (zod).
- **Graph layer** split into `specs/` (per-category node catalogue), `queries`,
  `mutations`, `actions` (reducer) and `persistence`.
- **Versioned persistence**: patch documents are `{ version: 1, graph }`, validated by
  zod, with automatic migration from the legacy `organum-infinitum:v1` key.
- **Undo/redo** via a reducer-backed history hook (`usePatchHistory`) with Ctrl+Z /
  Ctrl+Shift+Z / Ctrl+Y.
- **Audio runtime** decomposed into `reconcile`, `clockWorker`, `generators/` and
  `units/`, with `UnitHost`/`BeatSource`/`ContextSource`/`NoteReceiver` interfaces.
- **Seeded, deterministic scheduling** — generator randomness is injectable for tests and
  future replay features.
- **Tooling**: Vitest + Testing Library + v8 coverage, typed ESLint flat config, Prettier,
  EditorConfig, npm scripts for `verify`.
- **Test suite**: 144 tests (core, graph, audio, UI, integration) with a 70% coverage gate
  (currently ~92% statements).
- **CI workflow** running typecheck, lint, coverage and the production build.
- **Changesets** for release management, plus this changelog and `ROADMAP.md`.
- **Documentation**: expanded `README.md`, `AGENTS.md` contributor/agent guide.

### Changed

- `src/audio/engine.ts` is now a coordinator (~250 lines) instead of a monolith; unit
  construction is table-driven via `GENERATOR_FACTORY` / `SOUND_FACTORY`.
- Component tree reorganised under `ui/components` with presentational-only components;
  all state lives in `app/usePatchSession`.
- Sliders, choices and drawbars are accessible (`role="slider"`, keyboard support,
  ARIA labels), and sliders support keyboard stepping.
- Node catalogue no longer hard-codes layout in components: geometry tokens are exported
  from `graph/spec`.
- `vite.config.ts` is now preview-friendly (`base: "./"`, `allowedHosts`, `0.0.0.0`).

### Fixed

- Corrupt or foreign `localStorage` payloads can no longer crash the app or poison the
  audio graph — invalid nodes/edges are dropped and params coerced.
- Invalid connections (type mismatch, cycles, duplicates) are rejected with a reason
  instead of silently corrupting the patch.
- Reverb parameter changes are debounced so dragging a slider does not regenerate the
  impulse response on every frame.
- Activity indicators and cables no longer cause React re-renders at 60 fps.
- The `Choice` control no longer exposes two buttons with the same accessible name.

### Performance

- One shared `requestAnimationFrame` loop for all animated widgets.
- Engine telemetry polled at 4 Hz with identity-preserving state updates.
- Pulse history capped and pruned instead of growing unbounded.
- Graph mutations use structural sharing and short-circuit no-op updates.

### Security

- All external input to the graph passes through zod validation.

## [0.0.0] — 2026-01-01

- Initial prototype: React + Vite + Tailwind single-page organ patch editor.

[Unreleased]: https://github.com/Ulyanique/organ.lab.proto-2/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/Ulyanique/organ.lab.proto-2/releases/tag/v1.0.0
