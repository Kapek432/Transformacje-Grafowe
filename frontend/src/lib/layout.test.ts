import { describe, expect, it } from "vitest";
import { circleLayout, completeLayout, transformationLayout } from "./layout";

describe("layout", () => {
  it("places nodes on a circle at distinct points", () => {
    const positions = circleLayout(["a", "b", "c"]);

    expect(Object.keys(positions)).toEqual(["a", "b", "c"]);
    expect(new Set(Object.values(positions).map((p) => `${p.x},${p.y}`)).size).toBe(3);
  });

  it("uses a circle when nothing is known", () => {
    const graph = { nodes: [{"id": "a", "label": "a"}, {"id": "b", "label": "b"}], edges: [] };

    expect(completeLayout(graph)).toEqual(circleLayout(["a", "b"]));
  });

  it("keeps known positions and places new nodes near their neighbours", () => {
    const graph = {
      nodes: [{"id": "a", "label": "a"}, {"id": "b", "label": "b"}, {"id": "n", "label": "n"}],
      edges: [
        { id: "an", source: "a", target: "n" },
        { id: "bn", source: "b", target: "n" },
      ],
    };

    const positions = completeLayout(graph, { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } });

    expect(positions.a).toEqual({ x: 0, y: 0 });
    expect(Math.hypot(positions.n.x - 50, positions.n.y)).toBeLessThanOrEqual(71);
  });

  it("puts isolated new nodes to the right of the drawing", () => {
    const graph = { nodes: [{"id": "a", "label": "a"}, {"id": "z", "label": "z"}], edges: [] };

    expect(completeLayout(graph, { a: { x: 10, y: 20 } }).z).toEqual({ x: 110, y: 20 });
  });

  it("places the replacement in the gap between preserved neighbours", () => {
    const host = {
      nodes: [{ id: "s", label: "S" }, { id: "a1", label: "A" }, { id: "a2", label: "A" }],
      edges: [{ id: "sa", source: "s", target: "a1" }, { id: "aa", source: "a1", target: "a2" }],
    };
    const result = {
      nodes: [host.nodes[0], host.nodes[2], { id: "b", label: "B" }],
      edges: [{ id: "sb", source: "s", target: "b" }, { id: "ba", source: "b", target: "a2" }],
    };
    const known = { s: { x: 0, y: 0 }, a1: { x: 70, y: 0 }, a2: { x: 140, y: 0 } };

    expect(transformationLayout(host, result, known)).toEqual({ ...known, b: known.a1 });
  });
});
