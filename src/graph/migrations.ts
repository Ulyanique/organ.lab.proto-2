/**
 * Migration framework for the persisted patch document.
 *
 * The document schema (`{version, graph, view?}`) is versioned separately from
 * the app, and it *will* change: a new param kind, a renamed field, a different
 * edge shape. Without a migration path, the first such change silently drops
 * saved patches — the failure mode users report as "my patch disappeared".
 *
 * Design rules:
 *
 * - **Migrations are pure and ordered.** `migrations[n]` turns version `n` into
 *   version `n + 1`. There is no "jump" function: a v1 document on a v3 build
 *   walks v1→v2→v3, so every step stays individually testable.
 * - **Unknown future version is refused, not guessed.** A document newer than the
 *   build is reported as `unknown-major`, matching the LABS interoperability rule
 *   (never guess at a required structure you do not know).
 * - **A fixture per migration.** `tests/fixtures/migrations.ts` freezes a real
 *   document for every version that ever shipped; the test walks them all.
 * - **Nothing here parses the graph.** Graph-level sanitising stays in
 *   `parseGraph`, so a migration only reshapes the *envelope*.
 */

/** Oldest version this build can read. Bump only when dropping support. */
export const MIN_SUPPORTED = 1;

export type MigrationOutcome =
  | { ok: true; version: number; document: Record<string, unknown>; applied: number[] }
  | { ok: false; code: MigrationErrorCode; message: string; from: number | null };

export type MigrationErrorCode = "not-a-document" | "unknown-major" | "no-version" | "missing-step";

/** A single step: take the document at `from` and return the `from + 1` shape. */
export interface Migration {
  from: number;
  to: number;
  /** Short human description, surfaced in logs and tests. */
  describe: string;
  migrate(document: Record<string, unknown>): Record<string, unknown>;
}

/**
 * Registry of real steps. Keep it ordered and contiguous; `CURRENT_DOCUMENT_VERSION`
 * must equal the highest `to`.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    from: 1,
    to: 2,
    describe: "камера перестала быть частью патча: view убран из документа",
    migrate(document) {
      // `view` was device-specific camera state; carrying it between machines (and
      // through share links) moved the camera for the recipient. Drop it, keep
      // everything else — including unknown optional keys, which must survive.
      const rest = { ...document };
      delete rest.view;
      return { ...rest, version: 2 };
    },
  },
];

/** Version this build writes. Must equal the highest `to` in `MIGRATIONS`. */
export const CURRENT_DOCUMENT_VERSION = 2;

export function migrationsFrom(version: number): Migration[] {
  const chain: Migration[] = [];
  let cursor = version;
  for (;;) {
    const step = MIGRATIONS.find((candidate) => candidate.from === cursor);
    if (!step) break;
    chain.push(step);
    cursor = step.to;
  }
  return chain;
}

/**
 * Bring an arbitrary document up to the current version.
 *
 * Accepts the versioned document and, for legacy payloads, a bare graph (which is
 * a v1 document by definition — that is what v1 stores).
 */
export function migrateDocument(raw: unknown): MigrationOutcome {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      code: "not-a-document",
      message: "Патч не является документом",
      from: null,
    };
  }

  const candidate = raw as Record<string, unknown>;
  const declared = candidate.version;

  // A bare graph has no version field; treat it as the oldest supported shape.
  if (declared === undefined) {
    const looksLikeGraph = Array.isArray(candidate.nodes) && Array.isArray(candidate.edges);
    if (!looksLikeGraph) {
      return { ok: false, code: "no-version", message: "У патча нет версии", from: null };
    }
    return { ok: true, version: MIN_SUPPORTED, document: candidate, applied: [] };
  }

  if (typeof declared !== "number" || !Number.isFinite(declared)) {
    return { ok: false, code: "no-version", message: "Версия патча не число", from: null };
  }

  const version = Math.trunc(declared);
  if (version > CURRENT_DOCUMENT_VERSION) {
    return {
      ok: false,
      code: "unknown-major",
      message: `Патч новее этой версии приложения (формат ${version})`,
      from: version,
    };
  }
  if (version < MIN_SUPPORTED) {
    return {
      ok: false,
      code: "unknown-major",
      message: `Формат ${version} больше не поддерживается`,
      from: version,
    };
  }
  if (version === CURRENT_DOCUMENT_VERSION) {
    return { ok: true, version, document: candidate, applied: [] };
  }

  const chain = migrationsFrom(version);
  // Every version below current must have a step: a hole means we would have to
  // guess, and guessing at data shapes is how patches get corrupted.
  const reachable = chain.length > 0 ? chain[chain.length - 1].to : version;
  if (reachable !== CURRENT_DOCUMENT_VERSION) {
    return {
      ok: false,
      code: "missing-step",
      message: `Нет миграции с версии ${reachable} на ${CURRENT_DOCUMENT_VERSION}`,
      from: reachable,
    };
  }

  let document = candidate;
  for (const step of chain) {
    try {
      document = step.migrate(document);
    } catch {
      return {
        ok: false,
        code: "missing-step",
        message: `Миграция ${step.from} → ${step.to} не удалась`,
        from: step.from,
      };
    }
  }
  return {
    ok: true,
    version: CURRENT_DOCUMENT_VERSION,
    document,
    applied: chain.map((step) => step.from),
  };
}

/** Human list of supported versions, for error messages and docs. */
export function supportedVersions(): number[] {
  const versions = new Set<number>([CURRENT_DOCUMENT_VERSION]);
  for (const step of MIGRATIONS) {
    versions.add(step.from);
    versions.add(step.to);
  }
  return [...versions].sort((a, b) => a - b);
}
