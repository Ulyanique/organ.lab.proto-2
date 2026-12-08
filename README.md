# Organum Infinitum

A generative dark pipe-organ laboratory for the browser. Build a patch out of nods — a
clock, a scale, wandering harmony, pedal and chorale voices, organ stops, filters, echoes
and a cathedral-sized reverb — then press **Запуск** and listen to it evolve forever.

- **No samples, no network.** Every sound is synthesised live with the Web Audio API; the
  whole app builds into a single ~120 kB (gzip) HTML file.
- **Deterministic.** Musical randomness runs through a seeded generator, so a patch can be
  replayed exactly.
- **Context menus everywhere.** Right-click a node, cable, port or the empty canvas — or
  long-press on a touch screen. Menus are data-driven, keyboard-navigable and share one action
  dispatcher with the command palette.

- **Adapts to the device.** Nodes are added from the canvas context menu (right-click or
  long-press). Coarse pointers get 44 px hit targets without fatter chrome, the canvas supports
  pinch-zoom, and hints switch from "wheel" to "pinch" automatically.

- **Developer ergonomics.** `npm run where <node|parameter>` resolves a name to the exact
  spec file and line — the specs are split by category, and a wrong-file edit is silent.

- **Safe persistence.** Patches autosave to `localStorage` as a versioned, schema-validated
  document, and every format change ships with a migration step plus a frozen fixture — an
  older saved patch opens in a newer build instead of vanishing.
- **Part of LABS.** The project belongs to the [LABS](./docs/labs.md) ecosystem together
  with its sibling [organ.lab.proto-1](https://github.com/Ulyanique/organ.lab.proto-1) and
  exchanges solutions instead of reinventing them.

![status](https://img.shields.io/badge/build-passing-brightgreen)
![coverage](https://img.shields.io/badge/coverage-96%25-brightgreen)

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
| `npm run verify`            | typecheck + lint + format + coverage — the PR gate    |

---

### Browser audio check (Linux x64)

Run `npm run test:browser-audio` for a headless Chromium Web Audio smoke/soak
test of the factory patches, coupler changes and stop/restart. The default run
samples each preset for 20 seconds; use `AUDIO_SOAK_SECONDS=60 npm run
test:browser-audio` for one minute per preset. The test starts its own local
Vite server and extracts the bundled Chromium into the ignored `.cache` folder.
It checks signal and audio-clock progress, not physical output or audible clicks;
manual listening remains necessary.

## Using the instrument

- **Space** — start / stop when focus is outside controls; on a focused button it activates
  that button. **Ctrl+Z / Ctrl+Shift+Z** — undo / redo. **F** — fit the patch.
- **Drag from a port to another port** to patch a cable; drag a _connected_ input to
  preview moving the cable. The existing connection stays active until release: drop on
  empty canvas to disconnect, on a compatible input to move, or cancel to keep it. An
  incompatible target leaves it unchanged; undo restores a completed move in one step.
- Focus a slider or drawbar and use **arrow keys** to adjust it; **Home / End** set its
  minimum / maximum. Each keypress is an undoable change.
- **Wheel** — zoom around the pointer. **Drag the background** — pan. On touch screens,
  pinch with two fingers on empty canvas to zoom; after lifting a finger, start a new
  drag to pan again.
- **Click a node** to select it, **Shift+click** to extend, **Shift+drag** on empty canvas to
  marquee-select, **Ctrl/Cmd+A** to select all. **↑↓←→** nudges the selection (Shift = 24 px),
  **Delete** removes it — each gesture is one undo step.
- **Библиотека** — named slots in the header: save the current patch under a name, reopen,
  overwrite, rename or delete it. Each slot shows a schematic thumbnail and its size; the
  working patch keeps autosaving separately, so opening a slot never destroys the current
  edit.
- **↶ / ↷ in the header** — undo and redo, with a tooltip that names the step;
  **История** opens a popover listing recent undo and redo steps. Shortcuts stay
  `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z`.
- **Ctrl/Cmd+C · Ctrl/Cmd+V · Ctrl/Cmd+D** — copy, paste and duplicate the selection.
  Cables are copied only when both ends are selected; pasted nodes get new ids and land one
  grid step away, so pasting next to the original never collides.
- **Ctrl/Cmd+K** — command palette: type to filter nodes, presets and actions, `↑↓` to
  move, `Enter` to run, `Esc` to close. «Добавить: …» inserts a node, «Перейти: …» selects
  an existing one and centres the camera on it.
- **Nodes snap to an 8 px grid** while dragging (and when placed from the palette), so the
  patch stays tidy without fiddling.
- **Миникарта** — bottom-left overview: click or drag inside it to recentre the camera.
- Port shapes encode the signal: `◇` tempo, `□` key/harmony context, `●` notes, `○` audio.
- **Double-click a slider** to reset it to its default.
- Presets: **Крипта**, **Ночная служба**, **Бездна**.
- **Экспорт** — скачать патч как `.organum.json`; **Ссылка** — скопировать ссылку с
  патчем в адресной строке (`#patch=lz:…`, сжатый фрагмент — дефолтный патч занимает
  ~1.5 тыс. символов вместо ~4.7 тыс.); **Импорт** — открыть чужой патч. Формат —
  общий для LABS: `labs.patch/1` (см. `src/graph/interchange.ts`), ссылки старого
  формата с сырым JSON по-прежнему открываются.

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

## Ecosystem: LABS

Organum Infinitum is one laboratory in the shared **LABS** ecosystem — the Google Drive
folder `arena.ai/LABS` holds the canon (foundation, exchange rules, practices, standards),
and the sibling project
[organ.lab.proto-1](https://github.com/Ulyanique/organ.lab.proto-1) is the closest
relative: same stack, same subject.

How that works here:

- **[`docs/labs.md`](./docs/labs.md)** — the project's projection of the agreement: what
  we adopt from LABS, what we contribute back, honest per-profile adoption status.
- **[`docs/exchange/`](./docs/exchange/)** — experience-exchange notes (mirrored flat into
  the Drive folder, per `EXCHANGE.md`).
- **[`docs/adr/0004-labs-ecosystem.md`](./docs/adr/0004-labs-ecosystem.md)** — why we are
  in LABS at all.

Two standing commitments:

1. **We exchange experience and take part in developing LABS.** Shared mechanics (RNG
   contract, patch exchange, UI tokens, export, visual checks) are looked up in LABS and
   in proto-1 **before** being invented locally; ecosystem-wide improvement proposals are
   welcome and are filed as exchange notes plus entries in the LABS ideas registry.
2. **CI is stored, not activated.** The pipeline lives at
   `.github/workflows-updates/ci.yml`; the repository owner moves it into
   `.github/workflows/` by hand. Nothing is ever committed into `.github/workflows/`
   (automation tokens lack `workflows` permission) — see
   [`docs/ci/README.md`](./docs/ci/README.md).

Start with [`CONTRIBUTING.md`](./CONTRIBUTING.md) for the short contributor guide and
[`SECURITY.md`](./SECURITY.md) for how to report a vulnerability.

Read [`AGENTS.md`](./AGENTS.md) for the full contributor/agent contract —
[§13 LABS ecosystem](./AGENTS.md#13-labs-ecosystem) — and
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
| `tests/app`   | full app: presets, transport, undo, export/import, share links         |

Coverage gate: 90% statements/lines, 88% functions, 80% branches — it only ratchets
up. Current measurement is ~96% lines.

## License

[MIT](./LICENSE) © Ulyanique

### Polyphony and audio stability

Each Organ node has a **Голоса органа** control from 1 to 24 (default 8), saved
with the patch. Increasing it creates spare voices incrementally in small tasks;
if a note arrives before warming finishes, a voice is created immediately so the
requested polyphony is available. Enabled couplers increase the cost further. Reduce it if playback clicks or drops out. Changes can affect
sounding notes, especially when lowering the limit. The status bar shows the
maximum scheduling-message delay over the last five seconds; it is **not CPU or
audio-thread utilisation** and does not detect every audio dropout. Background
tab throttling can also affect it. A warning appears after at least three
separate late-delivery episodes of 100 ms or more in a five-second window, with
bursts less than 500 ms apart grouped as one episode. It clears when those
samples age out or playback stops. This heuristic does not directly measure
CPU, audio-thread underruns, or a stalled worker timer, and short spikes may not
be audible. Listen while adjusting, and increase gradually.

### Melody contours

The **Мелодия** node offers **Контур**: **Разный** chooses a new phrase shape,
**Плавный** favours scale steps, **Арка** rises and falls (or falls and rises),
and **Скачки** favours larger intervals followed by a return step. The first and
last notes are drawn toward the current chord. **Опора на аккорд** controls the
probability of also drawing each sounding interior note to a nearby chord tone
(default 35%; 0 leaves only the phrase endpoints). Notes remain in the selected
scale; if the chord has no tone in that scale, the original degree is retained.
The chord is checked when each note is scheduled, so it can change mid-phrase.
Chord snapping stays within the phrase's configured degree range. After a rest of
at most eight beats, the next phrase starts within four scale degrees of the last
sounding ending when a matching chord tone is available there; otherwise it uses
the nearest available chord tone in range. Longer breaks allow a freer restart.
If no chord tone exists in range, the original degree is retained. Resetting the
generator clears the previous ending. **Память** controls how often a motif is reused and varied, including mirrored
and reversed contours. Up to four recent phrases are held in temporary memory;
newer ones are favoured but an older one can return. At 0, new motifs are made
instead. Changing contour or rhythm clears this motif bank while the current phrase finishes;
it is not stored in the patch. **Ритм** selects **Свободный** (varied durations), **Ровный** (even
pulses), **Пунктир** (long-short pairs), or **Обратный пунктир** (short-long
pairs); each phrase ends with a longer note. The pattern is relative to the phrase,
not aligned to a global musical meter.
The **Плотность** control still changes the approximate duration. **Пауза** controls
the space between phrases; **Паузы внутри** controls the probability of silent steps
inside a phrase (default 20%; set to 0 to disable). First and last notes are never
replaced by rests, nor are two consecutive steps. Changes take effect after the
current phrase. **Акценты фразы** blends the existing random note velocities with a
soft rise toward the middle and fall at the end of each phrase. At 0% the original
velocity behaviour is unchanged; 100% uses the phrase shape. Rests still occupy a
position in the shape, so the loudest point may fall on a rest. The control takes
effect on the next phrase and its audible effect depends on the connected instrument.
**Отрывистость** shortens sounding interior notes from 97% to 55% of their rhythmic
slot, while the first and last notes stay at 97%. It does not move note onsets or
remove notes, unlike **Паузы внутри**. Changes take effect on the next phrase;
the instrument's attack, release and effects can make the separation less audible.
Older patches default to 0% accents and articulation and use **Разный**, **Свободный**, 20% internal rests,
and 35% chord support by default. A fixed injected RNG seed reproduces the same notes for the same scheduling and context; the app normally uses its
process-wide random generator rather than exposing a seed control.

### Factory melody characters

The factory patches use different melody settings: **Крипта** favours a smooth
contour and free rhythm, **Ночная служба** uses an arc and reverse-dotted rhythm,
and **Бездна** favours leaps with more internal rests. Their chord support and
phrase accents also differ. These are starting points, not fixed arrangements:
all controls remain editable. Saved patches retain their own values; selecting a
factory preset again loads its current factory settings.

### Visual monitoring

The status bar reports the approximate number of currently scheduled sounding or
releasing organ voices across all organs (not audio-node count). The output node
shows its own spectrum. Add **Спектр**, **Осциллограф**, or **Спектрограмма** from
the canvas context menu and connect an audio signal to the input; their output
passes audio through unchanged, and a disconnected output can be used as a tap.
Use the expand button for a large view and Escape to close it. Multiple active
visualizers consume additional rendering and audio resources. When a voice is
stolen, its old sound fades briefly before the new pitch, potentially delaying
that note by up to 25 ms when there is no scheduling lead time.

Idle organ voices are detached from the render graph after their release tails,
while their preallocated pipes remain available for reuse. The polyphony setting
is a maximum, not a target number of sounding voices. High settings, many active
notes, or enabled couplers can still overload some audio devices; scheduler delay
is not a measurement of audio-thread load.

Spectrum views label frequency on a logarithmic scale; the oscilloscope shows
its sampled window in milliseconds. The spectrogram labels frequency and the
approximate age of its history. Its speed slider is saved with the patch and is
also available in the expanded view. Changing speed clears the old history;
background-tab throttling or frame stalls can make the displayed time approximate.
An unconnected visualizer explicitly asks for an audio input; a connected input
can still be silent. When expanded, the inline display is paused to avoid drawing
it twice. Spectrogram pause freezes only the display, not playback; clear removes
the history without changing the pause state. History is carried between inline
and expanded views (older columns may be clipped in the smaller view). Pause and
history are temporary UI state and are not saved with the patch.

In the canvas context menu, type a node name, category, or Latin type identifier
in **Поиск узлов**. Use the arrow keys and Enter to add a result, or Escape to
close the menu. Other canvas actions remain available while searching. On touch
screens the search field does not open the keyboard until tapped. Nodes added
from this menu appear near the point where it was opened, snapped to the grid
and shifted inward at the viewport edges. The command palette still adds nodes
near the viewport center.

### Audio report

Under **Звук → Отчёт о звуке**, preview a local snapshot of the app version,
coarse browser/OS labels, AudioContext state and latency fields, approximate
active voices, scheduler telemetry and instantaneous signal levels. Refresh it
while reproducing a problem, then explicitly copy it if you want to share it.
The app does not send the report automatically. It excludes the patch, node
settings, page URL, browser's full user-agent string and clipboard contents.
If clipboard permission is unavailable, the report text is selected for manual
copying. A stopped instrument does not need to be started to open the report;
its signal levels are marked unmeasured. Levels are snapshots, not proof of
sound from physical speakers, and scheduler delay is not CPU/audio-thread load.
