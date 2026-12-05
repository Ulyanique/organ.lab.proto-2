# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Releases are prepared with [Changesets](https://github.com/changesets/changesets):
`npx changeset` while working, `npm run release` to version. Sections below `Unreleased`
are generated from those changesets.

## [Unreleased]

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
