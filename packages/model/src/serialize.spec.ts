import { describe, expect, it } from "@jest/globals";
import { districtId, fileBoxId } from "./ids.js";
import { serializeWorld } from "./index.js";
import type { CityStructure, World } from "./types.js";

const expected = `{
  "version": 1,
  "name": "demo",
  "nodes": [
    {
      "id": "city:4:demo",
      "kind": "city",
      "name": "demo",
      "parentId": null,
      "path": "",
      "mass": 1,
      "pose": {
        "x": 0,
        "z": 0,
        "width": 20,
        "depth": 20,
        "height": 8
      }
    },
    {
      "id": "box:10:src/app.ts",
      "kind": "box",
      "name": "app.ts",
      "parentId": "district:0:",
      "path": "src/app.ts",
      "unitKind": "file",
      "mass": 1,
      "pose": {
        "x": 1.23,
        "z": -1.23,
        "width": 10,
        "depth": 10,
        "height": 8
      }
    }
  ],
  "edges": [],
  "warnings": [
    {
      "path": "src/app.ts",
      "message": "unreadable"
    }
  ]
}
`;

function sample(): World {
  return {
    version: 1,
    name: "demo",
    nodes: [
      {
        id: fileBoxId("src/app.ts"),
        kind: "box",
        name: "app.ts",
        parentId: districtId(""),
        path: "src/app.ts",
        unitKind: "file",
        mass: 1,
        pose: { x: 1.225, z: -1.225, width: 10, depth: 10, height: 8 },
      },
      {
        id: "city:4:demo",
        kind: "city",
        name: "demo",
        parentId: null,
        path: "",
        mass: 1,
        pose: { x: 0, z: 0, width: 20, depth: 20, height: 8 },
      },
    ],
    edges: [],
    warnings: [{ path: "src/app.ts", message: "unreadable" }],
  };
}

describe("serializeWorld", () => {
  it("[015.2] [015.3] [015.4] writes canonical bytes with rounded coordinates and sorted nodes", () => {
    const text = serializeWorld(sample());
    expect(text).toBe(expected);
    expect(text.endsWith("\n")).toBe(true);
    expect(text.startsWith("{")).toBe(true);
    expect(serializeWorld(sample())).toBe(text);
  });

  it("[015.3] [015.4] omits absent optional keys and sorts warnings", () => {
    const world = sample();
    world.warnings = [
      { path: "b.ts", message: "b" },
      { path: "a.ts", message: "z" },
      { path: "a.ts", message: "a" },
    ];
    const text = serializeWorld(world);
    expect(text).not.toContain("packageName");
    expect(text.indexOf('"message": "a"')).toBeLessThan(text.indexOf('"message": "z"'));
    expect(text.indexOf('"path": "a.ts"')).toBeLessThan(text.indexOf('"path": "b.ts"'));
  });

  it("[014.3] writes edge keys canonically and rounds point coordinates half away from zero", () => {
    const world = sample();
    world.edges = [
      {
        id: "edge",
        kind: "road",
        parentId: "district",
        from: "a",
        to: "b",
        weight: 2,
        points: [{ x: 1.225, z: -1.225 }],
      },
    ];

    expect(serializeWorld(world)).toContain(`    {
      "id": "edge",
      "kind": "road",
      "parentId": "district",
      "from": "a",
      "to": "b",
      "weight": 2,
      "points": [
        {
          "x": 1.23,
          "z": -1.23
        }
      ]
    }`);
  });

  it("[015.4] sorts edges by parentId, from, to, and kind using UTF-8 bytes", () => {
    const world = sample();
    const edge = (
      id: string,
      parentId: string,
      from: string,
      to: string,
      kind: "road" | "portal",
    ): World["edges"][number] => ({
      id,
      kind,
      parentId,
      from,
      to,
      weight: 1,
      points: [],
    });
    world.edges = [
      edge("kind-road", "same", "same", "same", "road"),
      edge("to-z", "same", "same", "z", "portal"),
      edge("from-z", "same", "z", "a", "portal"),
      edge("utf8-supplementary", "\u{10000}", "a", "a", "portal"),
      edge("kind-portal", "same", "same", "same", "portal"),
      edge("utf8-bmp", "\uE000", "a", "a", "portal"),
      edge("to-a", "same", "same", "a", "portal"),
      edge("from-a", "same", "a", "a", "portal"),
    ];

    const serialized = JSON.parse(serializeWorld(world)) as World;
    expect(serialized.edges.map(({ id }) => id)).toEqual([
      "from-a",
      "to-a",
      "kind-portal",
      "kind-road",
      "to-z",
      "from-z",
      "utf8-bmp",
      "utf8-supplementary",
    ]);
  });

  it("[015.5] sorts nodes by path then id and warnings by path then message in UTF-8 byte order", () => {
    const node = (id: string, path: string): World["nodes"][number] => ({
      id,
      kind: "box",
      name: id,
      parentId: "city",
      path,
      mass: 1,
      pose: { x: 0, z: 0, width: 10, depth: 10, height: 8 },
    });
    const world: World = {
      version: 1,
      name: "demo",
      nodes: [
        node("supplementary", "\u{10000}"),
        node("b", "same"),
        node("bmp", "\uE000"),
        node("a", "same"),
      ],
      edges: [],
      warnings: [
        { path: "\u{10000}", message: "a" },
        { path: "same", message: "z" },
        { path: "\uE000", message: "a" },
        { path: "same", message: "a" },
      ],
    };
    expect("\u{10000}" < "\uE000").toBe(true);
    const serialized = JSON.parse(serializeWorld(world)) as World;
    expect(serialized.nodes.map(({ id }) => id)).toEqual(["a", "b", "bmp", "supplementary"]);
    expect(serialized.warnings).toEqual([
      { path: "same", message: "a" },
      { path: "same", message: "z" },
      { path: "\uE000", message: "a" },
      { path: "\u{10000}", message: "a" },
    ]);
  });

  it("[006.3] accepts a World and rejects a CityStructure at compile time", () => {
    const city: CityStructure = { version: 1, name: "demo", nodes: [], edges: [], warnings: [] };
    // @ts-expect-error serializeWorld takes a World. A CityStructure is never serialized.
    const writeCity = (): string => serializeWorld(city);
    expect(typeof writeCity).toBe("function");
    const world: World = { version: 1, name: "demo", nodes: [], edges: [], warnings: [] };
    expect(JSON.parse(serializeWorld(world))).toEqual(world);
  });

  it("[014.3] throws on a non-finite coordinate", () => {
    const world = sample();
    world.nodes[0]!.pose.x = Number.POSITIVE_INFINITY;

    expect(() => serializeWorld(world)).toThrow("coordinate is not finite");
  });

  it("does not mutate node poses or warning order", () => {
    const world = sample();
    world.warnings = [
      { path: "z.ts", message: "last" },
      { path: "a.ts", message: "first" },
    ];
    const pose = { ...world.nodes[0]!.pose };
    const warnings = world.warnings.map((warning) => ({ ...warning }));

    serializeWorld(world);

    expect(world.nodes[0]!.pose).toEqual(pose);
    expect(world.warnings).toEqual(warnings);
  });
});
