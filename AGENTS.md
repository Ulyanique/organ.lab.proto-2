# AGENTS.md

Operational guide for AI agents and new contributors working on **Organum Infinitum**.
Read this before touching code. It is the contract for _how_ we build, not just _what_.

---

## 1. What this project is

A browser-based generative pipe-organ laboratory. A node graph (clock → harmony →
pedal/chorale/melody → organ voices → filter/delay/reverb → output) is compiled into a
live Web Audio graph that plays an endless, slowly evolving patch.

Three layers, strictly separated:

| Layer             | Path                    | Depends on        | Rule                                                                                    |
| ----------------- | ----------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| **Core / domain** | `src/core`, `src/graph` | nothing but `zod` | Pure functions and data. No DOM, no AudioContext, no React.                             |
| **Audio runtime** | `src/audio`             | `core`, `graph`   | Owns Web Audio nodes; talks to units through interfaces in `unit.ts` / `types.ts`.      |
| **UI**            | `src/ui`, `src/app`     | all of the above  | Rendering and side-effect orchestration only. No music theory, no graph mutation logic. |

Dependency direction is **one-way**: `core ← graph ← audio ← app → ui`. Importing upward
is a bug. `src/ui` may import from `core` for helpers, but never reach back into `app`.

---

## 2. Golden rules

1. **Purity first.** Anything that can be a pure function must be one. Stateful code
   belongs to a single named boundary (`usePatchSession`, `Engine`, `Transport`).
2. **Immutability.** Graph mutations return new objects and never mutate their input
   (`src/graph/mutations.ts`). Structural sharing is expected.
3. **Validate at the edges.** Untrusted data (localStorage, imports, URLs) passes
   through `zod` schemas in `src/core/schema.ts`. Never trust `JSON.parse`.
4. **No `any`.** `@typescript-eslint/no-explicit-any` is an error. Use `unknown` and
   narrow.
5. **Deterministic music.** All randomness goes through `src/core/random.ts` (`Rng`), so
   a seed reproduces a session byte-for-byte.
6. **Every behaviour gets a test.** New pure logic → unit test. New UI interaction →
   component test. New engine path → test against `tests/fakes/audioContext.ts`.
7. **No regressions in the quality gate.** `npm run verify` must pass before a PR.

---

## 3. Directory map

```
src/
  core/                 # pure primitives: math, rng, music theory, ids, zod schemas
  graph/
    specs/              # node catalogue, one file per category
    spec.ts             # catalogue barrel + layout geometry (pure)
    types.ts            # Graph, NodeData, Edge, View, PortRef
    queries.ts          # read-only graph helpers (checkConnection, reaches…)
    mutations.ts        # pure graph edits (connect, moveNode, patchParams…)
    actions.ts          # PatchAction union + reducer over mutations
    persistence.ts      # versioned document, storage load/save, sanitising
    presets.ts          # factory patches
  audio/
    types.ts            # BeatSource / ContextSource / NoteReceiver contracts
    unit.ts             # Unit base class + UnitHost service interface
    reconcile.ts        # graph → live unit diffing + topological order
    clockWorker.ts      # worker-driven look-ahead ticker (setInterval fallback)
    engine.ts           # AudioContext lifecycle + scheduler + telemetry
    generators/         # clock, key, harmony, melody, pedal, chorale
    units/              # organ, filter, delay, reverb, output
  ui/
    tokens.ts           # palette + layout constants
    lib/                # viewport math, formatters, cn(), frame ticker
    hooks/              # useFrame, useViewport, usePatchHistory, useHotkeys…
    components/         # presentational React components (no engine logic)
  app/
    usePatchSession.ts  # THE stateful boundary (graph + engine + storage)
    OrganLabApp.tsx     # composition root
tests/
  core/ graph/ audio/ ui/ app/
  fakes/audioContext.ts # hand-rolled Web Audio fake
```

---

## 4. How to add a node type

1. Add the id to `nodeTypeSchema` in `src/core/schema.ts`.
2. Add a `NodeSpec` entry in the matching `src/graph/specs/*.ts` file with ports and
   params.
3. If it makes sound, add a `Unit` subclass under `src/audio/units/` and register it in
   `SOUND_FACTORY` (`units/index.ts`).
4. If it generates music, extend `Generator` under `src/audio/generators/` and register
   it in `GENERATOR_FACTORY`.
5. Add it to a preset so it is reachable in the UI.
6. Add tests: spec coverage is automatic (catalogue test), plus a unit/generator test.

`src/graph/spec.ts` exports `SPECS` and the layout constants that the node renderer
uses — do not hard-code pixel sizes elsewhere.

---

## 5. How to add a parameter control

1. Add a `ParamSpec` variant in `src/graph/specTypes.ts`.
2. Render it in `NodeView` and implement the control under
   `src/ui/components/controls/`.
3. Controls are **controlled components**: they receive `value` + `onChange` and never
   touch the store directly.
4. Cover keyboard interaction and ARIA roles in a component test.

---

## 6. Engine invariants

- Generators are called once per tick **per transport**. A tick returns a beat window
  `[b0, b1]`; generators must schedule everything inside it, nothing earlier.
- `reconcile()` is idempotent: calling it twice with the same graph must not create or
  rewire anything.
- Audio cables are keyed by **edge id**, so re-ordering edges is cheap.
- Generator execution order is topological on the `ctx` graph (upstream harmony first).
- Never schedule audio at a time earlier than `ctx.currentTime`; clamp instead.
- All nodes are owned by the unit that created them and released in `dispose()`.

---

## 7. Testing policy

| Target                                 | Tool                                   | Notes                                  |
| -------------------------------------- | -------------------------------------- | -------------------------------------- |
| Pure logic (`core`, `graph`, `ui/lib`) | Vitest                                 | Fast, no DOM.                          |
| Audio runtime                          | Vitest + `tests/fakes/audioContext.ts` | Assert on scheduling calls.            |
| Components / hooks                     | Vitest + Testing Library (`jsdom`)     | Query by role/label, not CSS.          |
| Integration                            | `tests/app`                            | Renders the whole app; audio is faked. |

Coverage gates live in `vitest.config.ts` (70% floor, we currently sit ~92%). Never lower
a threshold to make a PR green — add the test instead.

Useful commands:

```bash
npm run test            # one shot
npm run test:watch      # TDD loop
npm run test:coverage   # gate check
npm run verify          # typecheck + lint + coverage
```

---

## 8. Code style

- Prettier is the source of truth for formatting (`npm run format`).
- ESLint (flat config, typed rules) enforces correctness; run `npm run lint:fix`.
- Naming: `PascalCase` components/types, `camelCase` functions/variables, `SCREAMING_SNAKE`
  module constants.
- Comments explain **why**; restating the code is noise.
- UI copy is Russian (the instrument's language); code identifiers and comments are English.

---

## 9. Change management

- Versioning follows **SemVer**; releases are driven by **Changesets** (`.changeset/`).
- Every user-facing change needs a changeset:
  `npx changeset` → pick `minor`/`patch`/`major`.
- `CHANGELOG.md` is generated from changesets (`npm run release`). Do not hand-edit the
  released sections.
- Commit messages: Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `test:`,
  `docs:`, `chore:`).

---

## 10. Performance budget

The app must stay at 60 fps while playing. Guardrails:

- One shared `requestAnimationFrame` loop (`src/ui/lib/ticker.ts`); never start your own.
- Animated indicators write to `style` directly, not through React state.
- Engine telemetry is polled at 4 Hz (`useEngineStatus`), not per frame.
- `NodeView` is `memo`ised — keep prop references stable (`connectedIn` strings, etc.).
- Avoid work in `reconcile()` on every keystroke: only structural changes should reach it.
- Audio node creation happens on graph changes, never inside the scheduler loop.

If a change risks the budget, measure with the Performance panel and note the numbers in
the PR description.

---

## 11. Accessibility

- Every control has an accessible name; sliders and drawbars are `role="slider"` with
  keyboard support.
- Focus outlines are never removed without a visible replacement.
- Global hotkeys ignore inputs/textareas and `contentEditable` targets.

---

## 12. Definition of done

A change is done when:

- [ ] `npm run verify` passes (typecheck, lint, coverage gate).
- [ ] New behaviour has tests; existing tests still pass.
- [ ] A changeset exists for user-facing changes.
- [ ] Docs (`README.md`, `ROADMAP.md`) are updated if the public surface changed.
- [ ] No new `any`, no upward imports, no duplicated layout constants.
