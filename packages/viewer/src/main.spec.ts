import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { addEdge, hitId, removeDrawnMeshes, requestPointerLock, setSignVisibility } from "./main.js";
import { CELL_SIZE, EDGE_KIND, EDGE_PICK_HEIGHT, EDGE_PICK_WIDTH, EDGE_THICKNESS, SIGN_ROLE } from "./types.js";

function intersection(object: THREE.Object3D): THREE.Intersection {
  return { object } as THREE.Intersection;
}

describe("hitId", () => {
  it("skips a hidden object and returns the next visible id", () => {
    const hidden = new THREE.Mesh();
    hidden.visible = false;
    hidden.userData = { id: "roof" };
    const visible = new THREE.Mesh();
    visible.userData = { id: "wall" };
    expect(hitId([intersection(hidden), intersection(visible)])).toBe("wall");
  });

  it("returns null when every hit is hidden", () => {
    const hidden = new THREE.Mesh();
    hidden.visible = false;
    hidden.userData = { id: "roof" };
    expect(hitId([intersection(hidden)])).toBeNull();
  });

  it("[027.2] returns an edge id from a visible pick and keeps a nearer block ahead of the road", () => {
    const road = new THREE.Mesh();
    road.visible = true;
    road.userData = { id: "e-in" };
    const block = new THREE.Mesh();
    block.visible = true;
    block.userData = { id: "core" };
    expect(hitId([intersection(block), intersection(road)])).toBe("core");
    expect(hitId([intersection(road)])).toBe("e-in");
  });
});

describe("setSignVisibility", () => {
  it("shows wall plaques on the street and the roof plaque overhead", () => {
    const scene = new THREE.Scene();
    const wall = new THREE.Mesh();
    wall.userData = { role: SIGN_ROLE.WALL };
    wall.visible = true;
    const roof = new THREE.Sprite();
    roof.userData = { role: SIGN_ROLE.ROOF };
    roof.visible = false;
    scene.add(wall, roof);

    setSignVisibility(scene, true);
    expect(wall.visible).toBe(false);
    expect(roof.visible).toBe(true);

    setSignVisibility(scene, false);
    expect(wall.visible).toBe(true);
    expect(roof.visible).toBe(false);
  });
});

describe("removeDrawnMeshes", () => {
  it("disposes the shared sign texture once and keeps the sprite geometry", () => {
    const scene = new THREE.Scene();
    const light = new THREE.AmbientLight();
    scene.add(light);
    const texture = new THREE.CanvasTexture(undefined as unknown as HTMLCanvasElement);
    const mapDispose = vi.spyOn(texture, "dispose");
    const wallGeometryDisposes: ReturnType<typeof vi.spyOn>[] = [];
    const wallMaterialDisposes: ReturnType<typeof vi.spyOn>[] = [];
    for (let index = 0; index < 4; index += 1) {
      const geometry = new THREE.PlaneGeometry(1, 1);
      const material = new THREE.MeshBasicMaterial({ map: texture });
      wallGeometryDisposes.push(vi.spyOn(geometry, "dispose"));
      wallMaterialDisposes.push(vi.spyOn(material, "dispose"));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData = { id: "core", role: SIGN_ROLE.WALL };
      scene.add(mesh);
    }
    const spriteMaterial = new THREE.SpriteMaterial({ map: texture });
    const spriteMaterialDispose = vi.spyOn(spriteMaterial, "dispose");
    const sprite = new THREE.Sprite(spriteMaterial);
    sprite.userData = { id: "core", role: SIGN_ROLE.ROOF };
    const spriteGeometryDispose = vi.spyOn(sprite.geometry, "dispose");
    scene.add(sprite);
    const drawnGeometry = new THREE.BoxGeometry(1, 1, 1);
    const drawnMaterial = new THREE.MeshStandardMaterial();
    const drawnGeometryDispose = vi.spyOn(drawnGeometry, "dispose");
    const drawnMaterialDispose = vi.spyOn(drawnMaterial, "dispose");
    scene.add(new THREE.Mesh(drawnGeometry, drawnMaterial));
    const pickGeometry = new THREE.BoxGeometry(1, 0.06, 1);
    const pickMaterial = new THREE.MeshBasicMaterial();
    const pickGeometryDispose = vi.spyOn(pickGeometry, "dispose");
    const pickMaterialDispose = vi.spyOn(pickMaterial, "dispose");
    scene.add(new THREE.Mesh(pickGeometry, pickMaterial));

    removeDrawnMeshes(scene);

    expect(mapDispose).toHaveBeenCalledTimes(1);
    expect(wallMaterialDisposes.every((spy) => spy.mock.calls.length === 1)).toBe(true);
    expect(wallGeometryDisposes.every((spy) => spy.mock.calls.length === 1)).toBe(true);
    expect(spriteMaterialDispose).toHaveBeenCalledTimes(1);
    expect(spriteGeometryDispose).not.toHaveBeenCalled();
    expect(drawnGeometryDispose).toHaveBeenCalledTimes(1);
    expect(drawnMaterialDispose).toHaveBeenCalledTimes(1);
    expect(pickGeometryDispose).toHaveBeenCalledTimes(1);
    expect(pickMaterialDispose).toHaveBeenCalledTimes(1);
    expect(scene.children).toEqual([light]);
  });
});

it("[026.1] ships a screen-space aim mark that does not take pointer events", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  expect(html).toContain('id="aim" hidden');
  expect(html).toContain('id="aim-mark"');
  expect(html).toContain('id="aim-label"');
  expect(html).toContain("cursor: none");
  expect(html).toContain("pointer-events: none");
  expect(html).toContain("can-enter");
  expect(html).toContain("label-below");
});

describe("requestPointerLock", () => {
  it("[029.3] swallows a rejected lock request", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    requestPointerLock({
      requestPointerLock: () => Promise.reject(new Error("denied")),
    });
    await new Promise((resolve) => setImmediate(resolve));
    process.off("unhandledRejection", onUnhandled);
    expect(unhandled).toEqual([]);
  });
});

describe("addEdge", () => {
  it("[027.1] [027.3] marks the slab and a shorter undrawn pick box with the edge id", () => {
    const scene = new THREE.Scene();
    addEdge(scene, {
      id: "e-in",
      kind: EDGE_KIND.ROAD,
      from: "other",
      to: "core",
      weight: 1,
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 4 },
      ],
    });
    const meshes = scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
    expect(meshes).toHaveLength(2);
    expect(meshes.every((mesh) => mesh.userData.id === "e-in")).toBe(true);
    const pick = meshes.find((mesh) => mesh.material instanceof THREE.MeshBasicMaterial);
    const drawn = meshes.find((mesh) => mesh.material instanceof THREE.MeshStandardMaterial);
    if (!pick || !drawn || !(pick.material instanceof THREE.MeshBasicMaterial)) throw new Error("missing edge meshes");
    expect(pick.visible).toBe(true);
    expect(pick.material.colorWrite).toBe(false);
    expect(pick.material.depthWrite).toBe(false);
    const pickGeo = pick.geometry;
    const drawnGeo = drawn.geometry;
    if (!(pickGeo instanceof THREE.BoxGeometry) || !(drawnGeo instanceof THREE.BoxGeometry)) throw new Error("missing box");
    expect(pickGeo.parameters.width).toBe(EDGE_PICK_WIDTH);
    expect(pickGeo.parameters.height).toBe(EDGE_PICK_HEIGHT);
    expect(EDGE_PICK_HEIGHT).toBeGreaterThan(0);
    expect(EDGE_PICK_HEIGHT).toBeLessThan(EDGE_THICKNESS);
    expect(pickGeo.parameters.height).toBeLessThan(drawnGeo.parameters.height);
    expect(pick.position.y).toBe(drawn.position.y);
    expect(pick.position.y + pickGeo.parameters.height / 2).toBeLessThan(drawn.position.y + drawnGeo.parameters.height / 2);
    expect(EDGE_PICK_WIDTH).toBeGreaterThan(drawnGeo.parameters.width);
    expect(EDGE_PICK_WIDTH).toBeLessThan(CELL_SIZE);
  });

  it("adds nothing for a zero-length segment", () => {
    const scene = new THREE.Scene();
    addEdge(scene, {
      id: "e-zero",
      kind: EDGE_KIND.ROAD,
      from: "a",
      to: "b",
      weight: 1,
      points: [
        { x: 1, z: 1 },
        { x: 1, z: 1 },
      ],
    });
    expect(scene.children).toHaveLength(0);
  });
});
