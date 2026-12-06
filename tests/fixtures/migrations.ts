/**
 * Frozen documents, one per version that ever shipped.
 *
 * These are *not* generated: they are the shapes real users have in
 * `localStorage` and in shared links, hand-written so a schema change cannot
 * quietly rewrite history. The migration test walks every entry and asserts the
 * result is a valid graph — so adding a version means adding a fixture, or the
 * test fails.
 */
import type { Graph } from "../../src/graph/types";

/** v0: the pre-versioning prototype stored a bare graph under `organum-infinitum:v1`. */
export const bareGraphV0: Graph = {
  nodes: [
    { id: "clock", type: "clock", x: 0, y: 0, params: { bpm: 84 } },
    { id: "out", type: "output", x: 200, y: 0, params: { level: 0.8 } },
  ],
  edges: [],
};

/** v1: the current versioned document (`{version: 1, graph, view?}`). */
export const documentV1 = {
  version: 1,
  graph: {
    nodes: [
      { id: "clock", type: "clock", x: 0, y: 0, params: { bpm: 84 } },
      { id: "harmony", type: "harmony", x: 200, y: 0, params: {} },
      { id: "out", type: "output", x: 440, y: 0, params: { level: 0.8 } },
    ],
    edges: [{ id: "e1", from: "clock", fromPort: 0, to: "harmony", toPort: 0 }],
  },
  view: { x: 10, y: 20, z: 1 },
} as const;

/**
 * v2: current. `view` moved out of the document — the camera is device state, not
 * part of the patch, so a shared link no longer yanks the recipient's viewport.
 */
export const documentV2 = {
  version: 2,
  graph: documentV1.graph,
} as const;

/**
 * Every known document shape, keyed by the version it declares (`0` = none).
 * Add an entry whenever a version ships — the test asserts the coverage.
 */
export const documentsByVersion: Record<number, unknown> = {
  0: bareGraphV0,
  1: documentV1,
  2: documentV2,
};
