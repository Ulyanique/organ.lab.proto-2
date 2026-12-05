import { describe, expect, it } from "vitest";
import { PRESETS, buildDefaultGraph } from "../../src/graph/presets";
import { checkConnection } from "../../src/graph/queries";
import { SPECS } from "../../src/graph/spec";
import { nodeTypeSchema } from "../../src/core/schema";

describe("presets", () => {
  it("exposes three uniquely-identified patches", () => {
    expect(PRESETS).toHaveLength(3);
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(3);
  });

  it.each(PRESETS.map((preset) => [preset.name, preset] as const))(
    "%s builds a structurally valid graph",
    (_name, preset) => {
      const graph = preset.build();
      const ids = new Set(graph.nodes.map((n) => n.id));
      expect(ids.size).toBe(graph.nodes.length);

      for (const node of graph.nodes) {
        expect(nodeTypeSchema.safeParse(node.type).success).toBe(true);
        for (const key of SPECS[node.type].params.map((p) => p.key)) {
          expect(node.params).toHaveProperty(key);
        }
      }

      for (const edge of graph.edges) {
        expect(ids.has(edge.from)).toBe(true);
        expect(ids.has(edge.to)).toBe(true);
        const check = checkConnection(
          { nodes: graph.nodes, edges: [] },
          { node: edge.from, port: edge.fromPort, dir: "out" },
          { node: edge.to, port: edge.toPort, dir: "in" },
        );
        expect(check.ok).toBe(true);
      }
    },
  );

  it("starts from a fresh graph each call", () => {
    const a = buildDefaultGraph();
    const b = buildDefaultGraph();
    expect(a).not.toBe(b);
    a.nodes[0].x = 9999;
    expect(b.nodes[0].x).not.toBe(9999);
  });
});
