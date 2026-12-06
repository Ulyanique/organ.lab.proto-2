# Security policy

Organum Infinitum is a static, client-side instrument: it has no backend, no accounts and
no telemetry. Audio is synthesised locally with the Web Audio API and generated impulse
responses; patches live in `localStorage` or travel as files/links you choose to share.

That small surface still deserves care. This document says what counts as a
vulnerability here and how to report it.

## Reporting a vulnerability

- **Do not open a public issue** for a security problem.
- Use GitHub's private reporting: repository **Security → Advisories → Report a
  vulnerability** (or "Report a security vulnerability" on the repository page).
- Include: affected version/commit, browser, a minimal reproduction (patch file or link
  are ideal, since patches are the untrusted input), impact, and any suggested fix.
- You can expect an acknowledgement within **5 working days**. Please give us a
  reasonable window (target: 90 days) before public disclosure; we will credit you
  unless you prefer otherwise.

## What we consider in scope

| Area                  | Example                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| Untrusted patch input | A crafted `.organum.json` or `#patch=` link that executes code, escapes the schema, or hangs the tab |
| Persistence           | Data from `localStorage` reaching the DOM/audio graph without validation                             |
| Import rendering      | File names, `app`/`savedAt` metadata or node ids that break the UI                                   |
| Dependency chain      | A vulnerable transitive package reachable from the shipped bundle                                    |
| Privacy               | Any network request, telemetry or third-party asset that should not exist                            |

Patch handling is deliberately defensive: everything passes through the zod schemas in
`src/core/schema.ts`, invalid nodes are dropped, cables are re-validated against the
rebuilt graph, and envelopes from a newer major version are refused instead of guessed
at (`src/graph/interchange.ts`).

## What is out of scope

- Self-inflicted DOM edits, or a compromised browser/extension.
- "It plays unpleasant sounds" — patches are user data, and a patch is allowed to sound
  awful.
- Denial of service that requires the user to import a hostile file they wrote
  themselves, unless it survives a reload or escapes the tab.
- Findings that only apply to unsupported browsers (we target current evergreen
  browsers).

## Supported versions

The project ships from `main`; only the latest release line receives fixes. When a fix
lands, it is released through the normal changeset flow and noted in `CHANGELOG.md`
without disclosing the exploit while users are still exposed.

## Hardening already in place

- No `eval`, no `new Function` in application code; the audio clock worker is built from
  a static source string.
- Strict TypeScript, `no-explicit-any` as an error, typed ESLint rules in the gate.
- Versioned, schema-validated persistence with migration and sanitisation at the edge.
- No third-party runtime scripts in the built HTML (single-file build, no CDN imports).
