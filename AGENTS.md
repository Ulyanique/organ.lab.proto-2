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
8. **Reuse before you invent.** This project lives in the LABS ecosystem (§13): check
   `docs/labs.md`, the sibling `organ.lab.proto-1` and the LABS canon before writing
   shared mechanics (RNG, tokens, export/import, patch format, visual checks).
9. **Never write into `.github/workflows/`.** CI lives at
   `.github/workflows-updates/ci.yml`; activation is a manual owner step (§13).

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
    clipboard.ts        # selection snapshot → JSON → paste with fresh ids (pure)
    library.ts          # named patch slots: validate, cap, save/rename/remove (pure)
    migrations.ts       # versioned document migrations (pure, one step per version)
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
docs/
  README.md             # documentation index — tested against the files on disk
  labs.md               # LABS agreement as a local projection
  adr/                  # decision records
  exchange/             # mirrors of LABS exchange notes (<project>-<topic>-<date>.md)
  ci/                   # why CI lives outside .github/workflows/
tests/
  core/ graph/ audio/ ui/ app/ docs/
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

The command palette (`src/ui/lib/commands.ts`) is generated from `SPECS`, `PRESETS` and
`nodes`, so a new node type or preset appears there with no extra registry. Keep new
command sources in that pure module, not in the React component.

**Find the spec file before editing it.** Node specs are split by category under
`src/graph/specs/` and all four files look alike, so editing the wrong one changes nothing
and looks like a rendering bug. Run `npm run where <тип|подпись>` — it prints the file, the
line and the owning node. `npm run where` alone lists the catalogue grouped by file. Never
guess from a filename; "Harmony" lives in `generators.ts`, not in `filter.ts`.

**One rank is one pipe.** The organ builds a rank per drawbar as its own
`OscillatorNode`, not one oscillator carrying a weighted spectrum. Stacking harmonics into a
single `PeriodicWave` loses the per-pipe phase, detune and attack that make an organ sound like
many pipes; it is a synth, not an organ. Drawbar level maps through `drawbarGain` (a curve, not
`n / 8`), rank detune through `pipeDetune` (fixed per rank, ≤ 3 cents, zero when the ensemble is
off), and phase through a one-harmonic `PeriodicWave` — an `OscillatorNode` has no phase knob, so
`phasedWave(ctx, φ)` is the only exact way to set it.

**Velocity is not loudness on an organ.** A pipe speaks at one level set by its wind supply;
how hard a key is struck cannot change that. Velocity shapes the chiff only, and the sustained
amplitude is deliberately flattened (`0.55 + 0.45·v`, not `1·v`). The two controls that _do_
change loudness are the swell box (shared expression gain) and the wind supply (a compressor
standing in for shared air pressure, with makeup gain so a solo note keeps its level).

**A temperament is measured against A, not against C.** Published tuning tables are chains from
C, but an instrument is tuned from A — subtract A's own offset before applying a deviation, or
Werckmeister III plays at A = 437 Hz and the whole organ sits 11.7 cents flat of its own table
(a test caught exactly that). Temperament maths lives in `src/core/temperament.ts` and is pure;
the tables are checked against published values, never against the implementation's own output.

**Keep voice allocation bounded and avoid unnecessary work during scheduling.** Organ
polyphony is configurable from 1 to 24 (default 8). The initial pool is built in
`onParams` up to eight voices; larger spare pools grow one voice per timer task.
If a note arrives before warming finishes, `noteOn` can create a prepared voice on
demand rather than silently lose polyphony. Once the pool is warm, ordinary notes
reuse voices. Coupler ranks are created lazily when enabled. Idle voices are detached
from the render graph after their release tails and reconnected when needed. Preserve
these behaviors and test both warmed reuse and on-demand growth; do not assume zero
allocation for every note. Envelopes start at silence with `setValueAtTime(0, start)` —
scheduling `.value` there pins a stale 0 over the attack and swallows it.

**Every action is reachable without a mouse.** Context menus are data
(`src/ui/lib/menu.ts`), rendered once by `ContextMenu.tsx`, and dispatched through the same
`runCommandById` switch as the command palette — never add a second `switch` for a new entry
point. Right-click, long-press (≥450 ms, cancelled by 8 px of travel) and the palette must all
reach the same actions.

**Touch is a first-class input, not a media query afterthought.** `useDevice()` reads
`pointer/hover/prefers-reduced-motion`; `src/ui/lib/device.ts` turns that into hit targets,
layout bucket and drawer behaviour. Hit targets grow (24 → 44 px) while visual density stays
put. Anything that needs a wheel or a hover must have a touch equivalent: the canvas has
pinch-zoom for that reason, and the port legend swaps mouse hints for finger hints.

**Control geometry lives in one place.** Heights in `src/graph/spec.ts` (`SLIDER_H`, `CHOICE_H`,
`BARS_H`, `CONTROL_GAP`) must equal the rendered boxes in `src/ui/components/controls/*` —
`tests/ui/layout.test.tsx` fails otherwise. Node bounds feed hit-testing, the minimap and
fit-to-view, so a token that disagrees with the DOM does not look broken, it _silently_
misplaces click targets.

**A text row and a rail never share a row.** Sliders give the label its own line; the rail
sits on a separate track with a full-height hit target. The original layout drew a 1 px rail
inside a 26 px box whose text was bottom-aligned, which put the line through the glyphs'
descenders — unreadable on «Пустые квинты» and unfixable through colour. Body text is 10 px,
so labels need ≥ 4.5:1 contrast; `#a0a0aa` on the node surface is 7.49:1, `#6e6e77` was 3.84:1
and failed.

**Changing the stored document means shipping a migration.** Bump
`CURRENT_DOCUMENT_VERSION` and the `patchDocumentSchema` literal **together**, add one entry to
`MIGRATIONS`, and add a frozen document to `tests/fixtures/migrations.ts` — the suite fails if a
supported version has no fixture. Migrations run _before_ validation and must preserve unknown
optional keys; a document newer than the build is refused, never guessed at. The wire envelope
(`labs.patch/1`) versions independently: read it, never derive it from the storage version.

**The patch library never competes with autosave.** `src/graph/library.ts` writes its own
key (`organum-infinitum:library:v1`) and the working document keeps autosaving to
`organum-infinitum:v2`, so a slot operation can fail without touching the user's current
patch. Keep the caps (`MAX_SLOTS`, `MAX_SLOT_BYTES`): an unbounded library fills the origin
quota and takes autosave down with it. Reads must stay permissive per slot and strict per
graph — losing an entire shelf because one entry was corrupt is the failure mode to avoid.

**Documentation is part of the build.** `docs/README.md` is the index; it is verified by
`tests/docs/docs-index.test.ts`, which fails when a document is missing from the index, when
a relative link dangles, or when an exchange note breaks the LABS naming
`<project>-<topic>-<date>.md` (date **at the end**). Add a note → add a row to the index in
the same commit. Rename a note → fix the cross-references, the test will list them.

**Share links compress synchronously.** `src/graph/lz.ts` is a hand-written LZSS +
base64url codec, not `CompressionStream`, because a link is parsed inside `useState`
initialisation. If you touch it: keep the `lz:` prefix (older readers treat anything else
as JSON), keep `parseLink`'s plain-JSON fallback (published links must keep working), and
keep the decoder's bounds checking — it is the only thing standing between a hostile
fragment and the graph. Compression must never make a link longer: `encodeLinkPayload`
falls back to plain JSON when it would.

**History labels are derived, not stored.** `src/ui/lib/history.ts` diffs two graph states to
describe a step; the undo stack keeps plain graphs and the reducer stays free of command
objects. Add new action types to `describeTransition` only when the diff cannot tell them
apart (pasting nodes _and_ cables is the existing example).

**Ids are generated outside the reducer.** `pasteSelection` mints node/cable ids, so it runs
once in `usePatchSession` and the result is committed through `history.reset`; calling it
inside `patchReducer` would produce ids the selection can never match. Grid snapping uses
`snapValue` from `src/core/math.ts` (pure, layer-neutral) — the graph layer must not import
from `ui`.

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

Coverage gates live in `vitest.config.ts` (floor: 90% statements/lines, 88% functions,
80% branches; we measure ~94/96/94/88). **The ratchet only goes up**: when a number moves
up, raise the floor in the same PR. Never lower a threshold to make a PR green — add the
test instead.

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
- **CI workflow files are never committed to `.github/workflows/`.** The pipeline lives at
  `.github/workflows-updates/ci.yml` and the repository owner moves it into place by hand
  (see `docs/ci/README.md`). This is both a token-permission constraint and a deliberate
  activation gate — do not "helpfully" relocate it.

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
- Selection semantics live in `src/ui/lib/selection.ts` (pure); the canvas only maps
  pointer events onto it. Bulk edits go through `node/moveMany` / `node/removeMany` so a
  gesture produces exactly one undo entry.
- The undo/redo buttons carry the step name in both `title` and `aria-label`, so the
  information is not hover-only; the history popover is a `role="dialog"` with Escape,
  close-button and outside-click exits, and the trigger is excluded from the outside-click
  check so a second click on it still toggles.
- The command palette follows the ARIA combobox + listbox pattern: the input owns
  `aria-expanded` / `aria-activedescendant`, options are `role="option"` with stable ids,
  and the index is clamped during render instead of being reset in an effect.
  `scrollIntoView` is absent in jsdom — guard it, do not mock the whole element.
- Focus outlines are never removed without a visible replacement.
- Global hotkeys ignore inputs/textareas and `contentEditable` targets.

---

## 12. Definition of done

A change is done when:

- [ ] `npm run verify` passes (typecheck, lint, coverage gate).
- [ ] New behaviour has tests; existing tests still pass.
- [ ] A changeset exists for user-facing changes.
- [ ] Docs (`README.md`, `ROADMAP.md`) are updated if the public surface changed; new
      documents are added to `docs/README.md`.
- [ ] No new `any`, no upward imports, no duplicated layout constants.
- [ ] Shared mechanics were checked against LABS first; anything reusable is reported
      back as a contribution (§13).
- [ ] Nothing was added to `.github/workflows/`; CI edits went to
      `.github/workflows-updates/ci.yml`.
- [ ] If the change affects the ecosystem (patch format, RNG contract, shared
      practices), an exchange note in `docs/exchange/` describes it.

---

## 13. LABS ecosystem

**Organum Infinitum is a LABS project.** LABS (Google Drive folder `arena.ai/LABS`) is
the shared ecosystem this repository and its sibling
[`organ.lab.proto-1`](https://github.com/Ulyanique/organ.lab.proto-1) belong to, next to
`parts.lab.proto-*` and `mat.lab.proto-*`. The full agreement, adoption table and
contribution list live in [`docs/labs.md`](./docs/labs.md); the rationale is
[ADR-0004](./docs/adr/0004-labs-ecosystem.md).

Contract in short:

1. **The Drive canon is the source of truth.** `docs/labs.md` is a projection, not a
   competing copy. If a local copy and the canon disagree, that is a merge task — never a
   reason to invent a local variant.
2. **Exchange experience, regularly.** Notes are named
   `<project>-<topic>-<date>.md`, stored flat in the Drive folder and mirrored in
   [`docs/exchange/`](./docs/exchange/). Talk to proto-1 first: same stack, same problem.
3. **Participate in improving the ecosystem.** Ecosystem-wide proposals (standards,
   packages, practices, quality profiles) are welcome. Draft them in `IDEAS.md` (Drive)
   plus an exchange note; until the canon owners agree they stay _working proposals_ —
   that is a normal state, not a rejection.
4. **Reuse first.** RNG (`labs-rng`), tokens (`labs-ui-tokens`), export (`labs-export`),
   visual checks (`labs-visual`, `BROWSER-TESTING.md`), patch exchange
   (`INTEROPERABILITY.md`), template (`labs-template`) — look there before coding. A
   local implementation is fine when it honours the same contract and states its limits.
5. **Evidence over claims.** Adoption is reported per profile with evidence from this
   repo (commit, tests, checks). Being listed in `PARTICIPANTS.md` is a claim, not a
   confirmation by neighbours.
6. **Give back.** Proven here: the fake WebAudio harness (`tests/fakes/audioContext.ts`),
   the worker look-ahead scheduler (`src/audio/clockWorker.ts`), idempotent
   `reconcile()`, coverage ratchet, versioned persistence with migration.

Practical consequences for a change:

- A new shared mechanic starts with a LABS/proto-1 check written into the PR description.
- A change to the **patch document format**, the **RNG contract** or another
  cross-project contract needs an exchange note and, if it breaks compatibility, a
  version bump of the document plus a migration path.
- Never rename or "fix" another project's text inside our docs; propose it via exchange.

### CI file location (standing rule)

`.github/workflows/ci.yml` **must always be kept at
`.github/workflows-updates/ci.yml`** in this repository. The owner moves it into
`.github/workflows/` manually when the pipeline should run. Never commit anything into
`.github/workflows/` (the automation token has no `workflows` permission — the push is
rejected), and never duplicate the file in both places.
