import { z } from "zod";

/**
 * Runtime schemas for the patch document.
 *
 * These are the single source of truth for persistence and import validation:
 * the graph store, the autosave layer and any future file/URL serialisation all
 * validate against these schemas instead of trusting `JSON.parse`.
 */

export const paramValueSchema = z.union([
  z.number().finite(),
  z.array(z.number().finite()).length(9),
]);

export const paramsSchema = z.record(z.string(), paramValueSchema);

export const nodeTypeSchema = z.enum([
  "clock",
  "key",
  "harmony",
  "melody",
  "pedal",
  "chorale",
  "organ",
  "filter",
  "delay",
  "reverb",
  "spectrum",
  "scope",
  "spectrogram",
  "output",
]);

export const nodeSchema = z.object({
  id: z.string().min(1),
  type: nodeTypeSchema,
  x: z.number().finite(),
  y: z.number().finite(),
  params: paramsSchema,
});

export const edgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  fromPort: z.number().int().nonnegative(),
  to: z.string().min(1),
  toPort: z.number().int().nonnegative(),
});

export const graphSchema = z.object({
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
});

export const viewSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().positive(),
});

/** Current serialised patch format. Bump when the on-disk shape changes. */
export const patchDocumentSchema = z.object({
  // Older documents are migrated to this shape before they are validated, so
  // only the current version has to parse.
  version: z.literal(2),
  graph: graphSchema,
  view: viewSchema.optional(),
});

export type NodeType = z.infer<typeof nodeTypeSchema>;
export type PatchDocument = z.infer<typeof patchDocumentSchema>;
