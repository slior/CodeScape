import { describe, expect, it } from "vitest";
import type { Edge, Node, Pose, World } from "@sw3d/model";
import {
  aimClientPoint,
  aimCue,
  aimSource,
  assertWorldVersion,
  breadcrumb,
  clampToWalkable,
  enterTarget,
  incidentEdges,
  labelBelowAim,
  pointerLockTransition,
  resolveWalk,
  showStepInCircle,
  startLoadedWorld,
  walkDirection,
} from "./helpers.js";
import {
  AIM_LABEL_GAP_PX,
  AIM_MARK_PX,
  AIM_SOURCE,
  EDGE_KIND,
  LOCK_INTERACTION,
  MOVE_KEY,
  NODE_KIND,
  WORLD_VERSION,
  type MoveKeys,
} from "./types.js";

function pose(x: number, z: number, width = 10, depth = 10, height = 8): Pose {
  return { x, z, width, depth, height };
}

function node(fields: {
  id: string;
  kind: Node["kind"];
  name: string;
  parentId: string | null;
  path: string;
  mass?: number;
  pose?: Pose;
  packageName?: string;
}): Node {
  const value: Node = {
    id: fields.id,
    kind: fields.kind,
    name: fields.name,
    parentId: fields.parentId,
    path: fields.path,
    mass: fields.mass ?? 1,
    pose: fields.pose ?? pose(0, 0),
  };
  if (fields.packageName !== undefined) value.packageName = fields.packageName;
  return value;
}

function edge(fields: {
  id: string;
  kind?: Edge["kind"];
  parentId: string;
  from: string;
  to: string;
  weight: number;
}): Edge {
  return {
    id: fields.id,
    kind: fields.kind ?? EDGE_KIND.ROAD,
    parentId: fields.parentId,
    from: fields.from,
    to: fields.to,
    weight: fields.weight,
    points: [],
  };
}

function world(): World {
  return {
    version: WORLD_VERSION,
    name: "dialectic",
    nodes: [
      node({ id: "city", kind: NODE_KIND.CITY, name: "dialectic", parentId: null, path: "", mass: 3, pose: pose(0, 0, 40, 40) }),
      node({ id: "core", kind: NODE_KIND.DISTRICT, name: "core", parentId: "city", path: "packages/core", mass: 2, pose: pose(2, 2, 20, 20), packageName: "dialectic-core" }),
      node({ id: "agents", kind: NODE_KIND.BUILDING, name: "agents", parentId: "core", path: "packages/core/src/agents", mass: 1, pose: pose(4, 4) }),
      node({ id: "box", kind: NODE_KIND.BOX, name: "Prompt", parentId: "agents", path: "packages/core/src/agents/prompt.ts", pose: pose(6, 6) }),
      node({ id: "portal", kind: NODE_KIND.PORTAL, name: "lodash", parentId: "city", path: "", packageName: "lodash" }),
      node({ id: "other", kind: NODE_KIND.DISTRICT, name: "cli", parentId: "city", path: "packages/cli", pose: pose(24, 2) }),
    ],
    edges: [
      edge({ id: "e-out", parentId: "city", from: "core", to: "portal", weight: 2, kind: EDGE_KIND.PORTAL }),
      edge({ id: "e-in", parentId: "city", from: "other", to: "core", weight: 4 }),
      edge({ id: "e-deep", parentId: "core", from: "agents", to: "agents", weight: 1 }),
    ],
    warnings: [],
  };
}

describe("breadcrumb", () => {
  it("lists containers from the city down to the current parent", () => {
    expect(breadcrumb(world(), "agents")).toEqual(["dialectic", "core", "agents"]);
    expect(breadcrumb(world(), "city")).toEqual(["dialectic"]);
  });
});

describe("incidentEdges", () => {
  it("splits depends-on and used-by and keeps weight", () => {
    const lists = incidentEdges(world(), "core");
    expect(lists.dependsOn.map((item) => [item.id, item.weight, item.to])).toEqual([["e-out", 2, "portal"]]);
    expect(lists.usedBy.map((item) => [item.id, item.weight, item.from])).toEqual([["e-in", 4, "other"]]);
  });
});

describe("enterTarget", () => {
  const city = world();

  it("returns a child district or building", () => {
    expect(enterTarget(city, "city", "core")).toBe("core");
    expect(enterTarget(city, "core", "agents")).toBe("agents");
  });

  it("returns null for a box, a portal, a miss, and a node outside the courtyard", () => {
    expect(enterTarget(city, "agents", "box")).toBeNull();
    expect(enterTarget(city, "city", "portal")).toBeNull();
    expect(enterTarget(city, "city", null)).toBeNull();
    expect(enterTarget(city, "city", "missing")).toBeNull();
    expect(enterTarget(city, "city", "agents")).toBeNull();
    expect(enterTarget(city, "city", "box")).toBeNull();
  });
});

describe("clampToWalkable", () => {
  it("breaks an equal-distance tie by smaller minimum x, then smaller minimum z, and returns the center", () => {
    const byX = clampToWalkable({ x: 0, z: 0 }, new Set(["0,-2", "-2,0"]));
    expect(byX).toEqual({ x: -1, z: 1 });

    const byZ = clampToWalkable({ x: 5, z: 0 }, new Set(["2,2", "2,-4"]));
    expect(byZ).toEqual({ x: 3, z: -3 });
  });

  it("moves a point inside a district footprint onto a street-cell center", () => {
    const street = new Set(["-2,4", "4,-2", "4,10", "10,4"]);
    expect(clampToWalkable({ x: 5, z: 5 }, street)).toEqual({ x: -1, z: 5 });
  });
});

describe("walkDirection", () => {
  const idle: MoveKeys = {
    [MOVE_KEY.FORWARD]: false,
    [MOVE_KEY.LEFT]: false,
    [MOVE_KEY.BACK]: false,
    [MOVE_KEY.RIGHT]: false,
  };

  it("strafes left on A and right on D when looking down -Z", () => {
    const forward = { x: 0, y: 0, z: -1 };
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.LEFT]: true })).toEqual({ x: -1, z: 0 });
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.RIGHT]: true })).toEqual({ x: 1, z: 0 });
  });

  it("strafes relative to the look direction", () => {
    const forward = { x: 1, y: 0, z: 0 };
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.LEFT]: true })).toEqual({ x: 0, z: -1 });
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.RIGHT]: true })).toEqual({ x: 0, z: 1 });
  });

  it("walks forward on W and back on S", () => {
    const forward = { x: 0, y: 0, z: -1 };
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.FORWARD]: true })).toEqual({ x: 0, z: -1 });
    expect(walkDirection(forward, { ...idle, [MOVE_KEY.BACK]: true })).toEqual({ x: 0, z: 1 });
  });
});

describe("resolveWalk", () => {
  it("keeps a point that is already inside a walkable cell", () => {
    expect(resolveWalk({ x: 0.25, z: 0.5 }, new Set(["0,0"]))).toEqual({ x: 0.25, z: 0.5 });
  });
});

describe("assertWorldVersion", () => {
  it("rejects a world whose version is not 1", () => {
    expect(() => assertWorldVersion({ version: 2 })).toThrow(/another version \(2\)/);
    expect(() => assertWorldVersion({ version: 0 })).toThrow(/another version \(0\)/);
    expect(() => assertWorldVersion({ version: WORLD_VERSION })).not.toThrow();
  });
});

describe("startLoadedWorld", () => {
  it("does not start a scene when the version is not 1", () => {
    const started: unknown[] = [];
    const messages: string[] = [];
    startLoadedWorld(
      { version: 2 },
      (world) => started.push(world),
      (text) => messages.push(text),
    );
    expect(started).toEqual([]);
    expect(messages).toEqual([
      `This world.json is from another version (2). This viewer reads version ${WORLD_VERSION}.`,
    ]);
  });

  it("starts a scene for version 1", () => {
    const started: unknown[] = [];
    startLoadedWorld({ version: WORLD_VERSION }, (world) => started.push(world), () => {});
    expect(started).toEqual([{ version: WORLD_VERSION }]);
  });
});

describe("aimCue", () => {
  it("names each block and withholds entry for a box, a portal, and a nested building", () => {
    const city = world();
    expect(aimCue(city, "city", "core")).toEqual({ label: "dialectic-core", enterable: true });
    expect(aimCue(city, "city", "other")).toEqual({ label: "cli", enterable: true });
    expect(aimCue(city, "core", "agents")).toEqual({ label: "agents", enterable: true });
    expect(aimCue(city, "city", "agents")).toEqual({ label: "agents", enterable: false });
    expect(aimCue(city, "agents", "box")).toEqual({ label: "Prompt", enterable: false });
    expect(aimCue(city, "city", "portal")).toEqual({ label: "lodash", enterable: false });
  });

  it("uses a portal or district name when packageName is absent, and drops a blank name", () => {
    const barePortal = world();
    const portal = barePortal.nodes.find((node) => node.id === "portal");
    if (!portal) throw new Error("missing portal");
    delete portal.packageName;
    expect(aimCue(barePortal, "city", "portal")).toEqual({ label: "lodash", enterable: false });

    const blankPackage = world();
    const packaged = blankPackage.nodes.find((node) => node.id === "portal");
    if (!packaged) throw new Error("missing portal");
    packaged.packageName = "  ";
    expect(aimCue(blankPackage, "city", "portal")).toEqual({ label: null, enterable: false });

    const blankName = world();
    const box = blankName.nodes.find((node) => node.id === "box");
    if (!box) throw new Error("missing box");
    box.name = "  ";
    expect(aimCue(blankName, "agents", "box")).toEqual({ label: null, enterable: false });
  });

  it("[028.2] names a road from both ends and drops a missing id, a missing end, or a blank end", () => {
    const city = world();
    expect(aimCue(city, "city", "e-in")).toEqual({ label: "cli → dialectic-core", enterable: false });
    expect(aimCue(city, "city", "e-out")).toEqual({ label: "dialectic-core → lodash", enterable: false });
    expect(aimCue(city, "city", null)).toEqual({ label: null, enterable: false });
    expect(aimCue(city, "city", "missing")).toEqual({ label: null, enterable: false });

    const broken = world();
    broken.edges.push(
      edge({ id: "e-miss-from", parentId: "city", from: "missing", to: "core", weight: 1 }),
      edge({ id: "e-miss-to", parentId: "city", from: "core", to: "missing", weight: 1 }),
    );
    expect(aimCue(broken, "city", "e-miss-from")).toEqual({ label: null, enterable: false });
    expect(aimCue(broken, "city", "e-miss-to")).toEqual({ label: null, enterable: false });

    const blankFrom = world();
    const district = blankFrom.nodes.find((node) => node.id === "core");
    if (!district) throw new Error("missing core");
    district.packageName = " ";
    expect(aimCue(blankFrom, "city", "e-out")).toEqual({ label: null, enterable: false });

    const blankTo = world();
    const portalEnd = blankTo.nodes.find((node) => node.id === "portal");
    if (!portalEnd) throw new Error("missing portal");
    portalEnd.packageName = " ";
    expect(aimCue(blankTo, "city", "e-out")).toEqual({ label: null, enterable: false });
  });
});

describe("aimSource", () => {
  it("[028.1] uses the view center only while locked on the street, and no aim over a control", () => {
    expect(aimSource(true, false, false)).toBe(AIM_SOURCE.CENTER);
    expect(aimSource(false, false, false)).toBe(AIM_SOURCE.POINTER);
    expect(aimSource(false, true, false)).toBe(AIM_SOURCE.POINTER);
    expect(aimSource(true, true, false)).toBe(AIM_SOURCE.POINTER);
    expect(aimSource(true, false, true)).toBe(AIM_SOURCE.NONE);
    expect(aimSource(false, true, true)).toBe(AIM_SOURCE.NONE);
  });
});

describe("pointerLockTransition", () => {
  const empty = { heldBeforeOverhead: false };
  const held = { heldBeforeOverhead: true };

  it("[029.1] remembers lock when overhead begins, restores it only on V, and drops it on a glide", () => {
    expect(pointerLockTransition(LOCK_INTERACTION.ENTER_OVERHEAD, false, true, empty)).toEqual({
      requestLock: false,
      heldBeforeOverhead: true,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.ENTER_OVERHEAD, false, false, empty)).toEqual({
      requestLock: false,
      heldBeforeOverhead: false,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.LEAVE_OVERHEAD_KEY, true, false, held)).toEqual({
      requestLock: true,
      heldBeforeOverhead: false,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.LEAVE_OVERHEAD_KEY, true, false, empty)).toEqual({
      requestLock: false,
      heldBeforeOverhead: false,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.LEAVE_OVERHEAD_GLIDE, true, false, held)).toEqual({
      requestLock: false,
      heldBeforeOverhead: false,
    });
  });

  it("[029.2] requests lock on a free street click and never on an overhead click", () => {
    expect(pointerLockTransition(LOCK_INTERACTION.CLICK, false, false, empty)).toEqual({
      requestLock: true,
      heldBeforeOverhead: false,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.CLICK, false, true, held)).toEqual({
      requestLock: false,
      heldBeforeOverhead: true,
    });
    expect(pointerLockTransition(LOCK_INTERACTION.CLICK, true, false, held)).toEqual({
      requestLock: false,
      heldBeforeOverhead: true,
    });
  });
});

describe("showStepInCircle", () => {
  it("hides the circle during a glide", () => {
    expect(showStepInCircle(true, true)).toBe(false);
    expect(showStepInCircle(true, false)).toBe(true);
    expect(showStepInCircle(false, false)).toBe(false);
  });
});

describe("aim placement", () => {
  it("keeps the mark at the canvas center until the pointer has a position", () => {
    const rect = { left: 10, top: 20, width: 100, height: 50 };
    expect(aimClientPoint(AIM_SOURCE.CENTER, rect, { x: 1, y: 2 })).toEqual({ x: 60, y: 45 });
    expect(aimClientPoint(AIM_SOURCE.POINTER, rect, null)).toEqual({ x: 60, y: 45 });
    expect(aimClientPoint(AIM_SOURCE.POINTER, rect, { x: 12, y: 22 })).toEqual({ x: 12, y: 22 });
  });

  it("flips the name below the mark when the name would leave the window", () => {
    expect(AIM_MARK_PX).toBe(14);
    expect(AIM_LABEL_GAP_PX).toBe(10);
    expect(labelBelowAim(0, 20, AIM_MARK_PX, AIM_LABEL_GAP_PX)).toBe(true);
    expect(labelBelowAim(200, 20, AIM_MARK_PX, AIM_LABEL_GAP_PX)).toBe(false);
  });
});
