# Organum Infinitum

A generative dark pipe-organ laboratory for the browser. Build a patch out of nods — a
clock, a scale, wandering harmony, pedal and chorale voices, organ stops, filters, echoes
and a cathedral-sized reverb — then press **Запуск** and listen to it evolve forever.

- **No samples, no network.** Every sound is synthesised live with the Web Audio API; the
  whole app builds into a single ~120 kB (gzip) HTML file.
- **Deterministic.** Musical randomness runs through a seeded generator, so a patch can be
  replayed exactly.
- **Safe persistence.** Patches autosave to `localStorage` as a versioned, schema-validated
  document.

![status](https://img.shields.io/badge/build-passing-brightgreen)
![coverage](https://img.shields.io/badge/coverage-92%25-brightgreen)

---

## Quick start

```bash
nvm use            # Node 22 (see .nvmrc)
npm install
npm run dev        # http://localhost:5173
```

| Command                     | What it does                                          |
| --------------------------- | ----------------------------------------------------- |
| `npm run dev`               | Vite dev server with HMR                              |
| `npm run build`             | Typecheck + single-file production build into `dist/` |
| `npm run preview`           | Serve the production build                            |
| `npm run test`              | Run the Vitest suite once                             |
| `npm run test:watch`        | TDD loop                                              |
| `npm run test:coverage`     | Coverage report + threshold gate                      |
| `npm run typecheck`         | `tsc --noEmit`                                        |
| `npm run lint` / `lint:fix` | ESLint flat config (typed rules, a11y)                |
| `npm run format`            | Prettier                                              |
| `npm run verify`            | typecheck + lint + coverage — the PR gate             |

---

## Using the instrument

- **Space** — start / stop. **Ctrl+Z / Ctrl+Shift+Z** — undo / redo. **F** — fit the patch.
- **Drag from a port to another port** to patch a cable; drag a _connected_ input to
  detach and move the cable.
- **Wheel** — zoom around the pointer. **Drag the background** — pan.
- Port shapes encode the signal: `◇` tempo, `□` key/harmony context, `●` notes, `○` audio.
- **Double-click a slider** to reset it to its default.
- Presets: **Крипта**, **Ночная служба**, **Бездна**.

### Signal flow

```
Темп ─┐                      ┌─ Педаль ─┐
Лад ──┴─▶ Гармония ──┐  ┌───▶│          ├─▶ Орган ─▶ Фильтр ─▶ Эхо ─▶ Реверб ─▶ Выход
                      └──┼───▶│ Хорал    │
                         │   ▶│ Мелодия  │
                         └────┴──────────┘
```

Control ports (`темп`, `лад`) are scheduled values, not audio; `ноты` routes scheduled
notes into instrument units; `звук` is a real Web Audio connection.

---

## Architecture

Three layers with one-way dependencies — `core → graph → audio → ui/app`:

```
src/
  core/      pure primitives: math, seeded RNG, music theory, ids, zod schemas
  graph/     node catalogue, pure mutations, reducer, persistence, presets
  audio/     Web Audio runtime: engine facade, reconcile, generators, units
  ui/        tokens, hooks, presentational components
  app/       the single stateful boundary (usePatchSession) + composition root
tests/       Vitest suites per layer + a hand-rolled Web Audio fake
```

Key design decisions:

- **The graph is data.** `src/graph/mutations.ts` contains pure, immutable edits; a small
  reducer (`actions.ts`) makes them undoable and replayable.
- **The engine reconciles, it doesn't rebuild.** `reconcile()` diffs the declarative graph
  against the live unit set, rewires only what changed, and returns generators in
  topological order.
- **Units see interfaces, not the engine.** `UnitHost` provides the `AudioContext`, master
  bus, noise buffer and a pulse callback, which keeps units testable with a fake.
- **One animation loop, one status poll.** 60 fps telemetry is written straight to the
  DOM; React only re-renders when a displayed value changes.
- **Everything at a boundary is validated.** `localStorage` and future imports pass
  through zod before touching the store.

Read [`AGENTS.md`](./AGENTS.md) for the full contributor/agent contract and
[`ROADMAP.md`](./ROADMAP.md) for where this is going.

---

## Versioning and releases

The project follows **SemVer** and uses **Changesets**:

```bash
npx changeset        # describe your change (patch/minor/major)
npm run release      # bump versions + regenerate CHANGELOG.md
```

`CHANGELOG.md` follows Keep a Changelog and is generated from the changesets in
`.changeset/`. Patch documents carry their own `version` field and are migrated on load.

## Testing

| Suite         | Covers                                                                 |
| ------------- | ---------------------------------------------------------------------- |
| `tests/core`  | math, seeded RNG, pitch/scale/chord theory, transport                  |
| `tests/graph` | catalogue integrity, mutations, queries, reducer, persistence, presets |
| `tests/audio` | every generator, every unit, reconciliation, engine lifecycle          |
| `tests/ui`    | controls, header, status bar, palette, viewport math, hooks            |
| `tests/app`   | full-app integration with a faked AudioContext                         |

The coverage gate is 70% across statements/branches/functions/lines; the current
headroom is ~92%.

## License

[MIT](./LICENSE) © Ulyanique
