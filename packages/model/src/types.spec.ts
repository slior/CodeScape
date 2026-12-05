import { describe, expect, it } from "@jest/globals";
import type { CityStructure, CodeGraph, Warning, World } from "./index.js";

/** `true` only when A and B are the same type. A mismatch is a type error, which fails the test run. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

describe("model types", () => {
  it("builds a code graph and a version-1 world without optional keys", () => {
    const graph: CodeGraph = {
      name: "demo",
      files: [{ path: "src/app.ts" }],
      units: [],
      imports: [],
      warnings: [],
    };
    const city: CityStructure = {
      version: 1,
      name: graph.name,
      nodes: [
        {
          id: "city",
          kind: "city",
          name: "demo",
          parentId: null,
          path: "",
          mass: 0,
        },
      ],
      edges: [],
      warnings: [],
    };
    const world: World = {
      version: 1,
      name: "demo",
      nodes: [
        {
          id: "city",
          kind: "city",
          name: "demo",
          parentId: null,
          path: "",
          mass: 0,
          pose: { x: 0, z: 0, width: 0, depth: 0, height: 8 },
        },
      ],
      edges: [],
      warnings: [],
    };
    expect(world.version).toBe(1);
    expect(city.name).toBe(graph.name);
    expect(world.nodes[0]?.pose.height).toBe(8);
    expect("pose" in (city.nodes[0] ?? {})).toBe(false);
  });

  it("[019.1] a Warning is path and message, and CodeGraph, CityStructure, and World each carry a Warning list", () => {
    const shapes: [
      Equal<Warning, { path: string; message: string }>,
      Equal<CodeGraph["warnings"], Warning[]>,
      Equal<CityStructure["warnings"], Warning[]>,
      Equal<World["warnings"], Warning[]>,
    ] = [true, true, true, true];
    expect(shapes).toEqual([true, true, true, true]);
  });
});
