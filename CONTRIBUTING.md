# Contributing

Thanks for helping with **Organum Infinitum**. This page is the short version; the
binding contract for code, tests and change management is [`AGENTS.md`](./AGENTS.md).

## Before you start

1. **Read the contract.** [`AGENTS.md`](./AGENTS.md) — layers, golden rules, testing
   policy, definition of done. [`docs/README.md`](./docs/README.md) — the map of all
   documents. [`docs/labs.md`](./docs/labs.md) — the LABS ecosystem rules (reuse before
   you invent, exchange what you learn).
2. **Check the ecosystem first.** Shared mechanics (RNG contract, patch exchange, UI
   tokens, export, visual checks) are looked up in LABS and in
   [`organ.lab.proto-1`](https://github.com/Ulyanique/organ.lab.proto-1) before anything
   new is written.
3. **Node 22** (`.nvmrc`), `npm install`.

## The loop

```bash
npm run dev          # Vite dev server on http://localhost:5173
npm run test:watch   # TDD loop
npm run verify       # typecheck + lint + format:check + coverage — the gate
npm run build        # single-file production build
```

`npm run verify` is exactly what CI runs. A PR that does not pass it is not ready.

## What a good PR looks like

- **Small and single-purpose.** One behaviour per PR; refactors separate from features.
- **Tests first.** New pure logic → unit test. New UI interaction → component test.
  New engine path → test against `tests/fakes/audioContext.ts`. Never lower a coverage
  threshold to go green — add the test.
- **A changeset.** `npx changeset` for any user-facing change (`patch` / `minor` /
  `major`); releases are cut with `npm run release`.
- **Conventional Commits**: `feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`,
  `chore:`. Breaking changes get `!` and a `BREAKING CHANGE:` footer.
- **Docs touched when the surface moves**: `README.md`, `ROADMAP.md`, `docs/labs.md`.
- **Ecosystem-facing changes** (patch format, RNG contract, a practice worth sharing)
  get an exchange note in `docs/exchange/` — see [`docs/labs.md`](./docs/labs.md).

## Things that will get a PR rejected

- `any`, upward imports between layers, duplicated layout constants.
- A new dependency without a note in the PR explaining what was rejected instead.
- Anything committed into `.github/workflows/` — CI lives at
  `.github/workflows-updates/ci.yml` and is activated by the owner
  ([why](./docs/ci/README.md)).
- Rewriting another project's text inside our docs; propose it through `docs/exchange/`
  instead.

## Publishing a patch (the interchange contract)

Patches travel as `labs.patch/1` (`src/graph/interchange.ts`): a versioned envelope
around the graph, validated with zod on the way in. Golden fixtures live in
`tests/fixtures/labs-patch-golden.ts`; if you change the format, bump the envelope
version and update the fixtures together.

## Reporting bugs / proposing ideas

Open an issue with the template. Security reports go through
[`SECURITY.md`](./SECURITY.md), not the public tracker.
