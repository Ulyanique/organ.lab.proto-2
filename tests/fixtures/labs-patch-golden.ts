/**
 * Golden fixtures for the LABS patch exchange (`labs.patch/1`).
 *
 * These are the canonical payloads other LABS projects (primarily
 * `organ.lab.proto-1`) can copy into their own tests to prove they open our
 * patches and that we open theirs. Keep them stable: if a fixture must change,
 * the envelope version or the document version must change with it.
 */
import type { Graph } from "../../src/graph/types";

/**
 * Smallest meaningful patch: clock + harmony + organ + output, three cables.
 * Only schema defaults are used, so the fixture stays valid across node-spec
 * refactors that do not change the wire contract.
 */
export const minimalGraph: Graph = {
  nodes: [
    { id: "clock", type: "clock", x: 0, y: 0, params: { bpm: 84 } },
    { id: "harmony", type: "harmony", x: 200, y: 0, params: {} },
    { id: "organ", type: "organ", x: 440, y: 0, params: {} },
    { id: "out", type: "output", x: 680, y: 0, params: { level: 0.8 } },
  ],
  edges: [
    { id: "e1", from: "clock", fromPort: 0, to: "harmony", toPort: 0 },
    { id: "e2", from: "organ", fromPort: 0, to: "out", toPort: 0 },
  ],
};

/** Hand-written wire payload: no producer involvement, proves the format is data. */
export const goldenEnvelope = {
  format: "labs.patch/1",
  version: 1,
  app: "organum-infinitum",
  savedAt: "2026-12-05T12:00:00.000Z",
  graph: minimalGraph,
  view: { x: 0, y: 0, z: 1 },
} as const;

/** Golden JSON as it appears on disk (proto-1 can copy this verbatim). */
export const goldenJson = `${JSON.stringify(goldenEnvelope, null, 2)}\n`;

/** Expected surviving size after import — edges must not silently disappear. */
export const minimalStats = { nodes: 4, edges: 2 };
