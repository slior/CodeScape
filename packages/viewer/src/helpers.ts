import type { Edge, Node, World } from "@sw3d/model";
import {
  CELL_CENTER_OFFSET,
  CELL_KEY_SEPARATOR,
  CELL_SIZE,
  MOVE_KEY,
  AIM_SOURCE,
  LOCK_INTERACTION,
  NODE_KIND,
  WORLD_VERSION,
  type AimCue,
  type AimPoint,
  type AimRect,
  type AimSource,
  type LockInteraction,
  type LockMemory,
  type LockTransition,
  type MoveKeys,
  type XyzPoint,
  type XzPoint,
} from "./types.js";

interface CellCorner {
  minX: number;
  minZ: number;
}

export function breadcrumb(world: World, parentId: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let current = world.nodes.find((node) => node.id === parentId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    names.push(current.name);
    if (current.parentId === null) break;
    const parentIdNext = current.parentId;
    current = world.nodes.find((node) => node.id === parentIdNext);
  }
  names.reverse();
  return names;
}

export function incidentEdges(world: World, nodeId: string): { dependsOn: Edge[]; usedBy: Edge[] } {
  return {
    dependsOn: world.edges.filter((edge) => edge.from === nodeId),
    usedBy: world.edges.filter((edge) => edge.to === nodeId),
  };
}

export function enterTarget(world: World, parentId: string, hitId: string | null): string | null {
  if (hitId === null) return null;
  const node = world.nodes.find((item) => item.id === hitId);
  if (!node) return null;
  if (node.parentId !== parentId) return null;
  if (node.kind === NODE_KIND.DISTRICT || node.kind === NODE_KIND.BUILDING) return hitId;
  return null;
}

function aimNodeName(node: Node): string | null {
  const rawName =
    node.kind === NODE_KIND.DISTRICT || node.kind === NODE_KIND.PORTAL
      ? node.packageName !== undefined
        ? node.packageName
        : node.name
      : node.name;
  const trimmed = rawName.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Names the block or dependency under the aim, and whether that block can be entered.
 *
 * @param world - Loaded world.
 * @param parentId - Courtyard the camera is in.
 * @param hitId - Node or edge id from the aim ray, or null on a miss.
 * @returns The tooltip and the enterable flag. An edge is never enterable.
 */
export function aimCue(world: World, parentId: string, hitId: string | null): AimCue {
  if (hitId === null) return { label: null, enterable: false };
  const node = world.nodes.find((item) => item.id === hitId);
  if (node) {
    return { label: aimNodeName(node), enterable: enterTarget(world, parentId, hitId) !== null };
  }
  const found = world.edges.find((item) => item.id === hitId);
  if (!found) return { label: null, enterable: false };
  const fromNode = world.nodes.find((item) => item.id === found.from);
  const toNode = world.nodes.find((item) => item.id === found.to);
  if (!fromNode || !toNode) return { label: null, enterable: false };
  const fromName = aimNodeName(fromNode);
  const toName = aimNodeName(toNode);
  if (fromName === null || toName === null) return { label: null, enterable: false };
  return { label: `${fromName} → ${toName}`, enterable: false };
}

/**
 * Chooses the ray for the aim mark.
 *
 * @param pointerLocked - True while the canvas holds pointer lock.
 * @param overhead - True while the top-down view is on.
 * @param overControl - True while the pointer is over the breadcrumb or the panel.
 * @returns `none` over a control, `pointer` when free or overhead, otherwise `center`.
 */
export function aimSource(pointerLocked: boolean, overhead: boolean, overControl: boolean): AimSource {
  if (overControl) return AIM_SOURCE.NONE;
  if (overhead || !pointerLocked) return AIM_SOURCE.POINTER;
  return AIM_SOURCE.CENTER;
}

/**
 * Decides whether the next interaction requests pointer lock, and the memory it leaves.
 *
 * @param interaction - What the person just did.
 * @param overhead - True while the top-down view is on. Used only for a click.
 * @param pointerLocked - True while the canvas holds pointer lock.
 * @param memory - Lock held when the top-down view began.
 * @returns The request and the remembered state after this interaction.
 */
export function pointerLockTransition(
  interaction: LockInteraction,
  overhead: boolean,
  pointerLocked: boolean,
  memory: LockMemory,
): LockTransition {
  if (interaction === LOCK_INTERACTION.ENTER_OVERHEAD) {
    return { requestLock: false, heldBeforeOverhead: pointerLocked };
  }
  if (interaction === LOCK_INTERACTION.LEAVE_OVERHEAD_KEY) {
    return { requestLock: memory.heldBeforeOverhead, heldBeforeOverhead: false };
  }
  if (interaction === LOCK_INTERACTION.LEAVE_OVERHEAD_GLIDE) {
    return { requestLock: false, heldBeforeOverhead: false };
  }
  return { requestLock: !overhead && !pointerLocked, heldBeforeOverhead: memory.heldBeforeOverhead };
}

/**
 * Whether the aim mark draws the step-in circle.
 *
 * @param enterable - True when the aim is a district or building that can be entered.
 * @param easing - True while the camera is gliding between courtyards.
 * @returns True only when the aim can be entered and the camera is not gliding.
 */
export function showStepInCircle(enterable: boolean, easing: boolean): boolean {
  return enterable && !easing;
}

/**
 * Whether the name should sit below the mark so it stays on screen.
 *
 * @param clientY - Vertical client position of the mark.
 * @param labelHeight - Rendered height of the name, in CSS pixels.
 * @param markPx - Size of the plus, in CSS pixels.
 * @param gapPx - Gap between the plus and the name, in CSS pixels.
 * @returns True when placing the name above the mark would leave the window.
 */
export function labelBelowAim(clientY: number, labelHeight: number, markPx: number, gapPx: number): boolean {
  return clientY < markPx / 2 + gapPx + labelHeight;
}

/**
 * Client position of the aim mark.
 *
 * @param source - Where the ray is cast from.
 * @param rect - Canvas rectangle in client pixels.
 * @param pointer - Last pointer position, or null before the first move.
 * @returns The pointer when it is known and the source follows it; otherwise the canvas center.
 */
export function aimClientPoint(source: AimSource, rect: AimRect, pointer: AimPoint | null): AimPoint {
  if (source === AIM_SOURCE.POINTER && pointer !== null) return pointer;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function parseCellKey(key: string): CellCorner | null {
  const comma = key.indexOf(CELL_KEY_SEPARATOR);
  if (comma <= 0) return null;
  const minX = Number(key.slice(0, comma));
  const minZ = Number(key.slice(comma + CELL_KEY_SEPARATOR.length));
  if (!Number.isFinite(minX) || !Number.isFinite(minZ)) return null;
  return { minX, minZ };
}

export function clampToWalkable(position: XzPoint, walkable: ReadonlySet<string>): XzPoint {
  let best: CellCorner | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const key of walkable) {
    const corner = parseCellKey(key);
    if (!corner) continue;
    const centerX = corner.minX + CELL_CENTER_OFFSET;
    const centerZ = corner.minZ + CELL_CENTER_OFFSET;
    const distance = Math.hypot(position.x - centerX, position.z - centerZ);
    if (!best) {
      best = corner;
      bestDistance = distance;
      continue;
    }
    const closer =
      distance < bestDistance ||
      (distance === bestDistance &&
        (corner.minX < best.minX || (corner.minX === best.minX && corner.minZ < best.minZ)));
    if (closer) {
      best = corner;
      bestDistance = distance;
    }
  }
  if (!best) throw new Error("no walkable cells");
  return { x: best.minX + CELL_CENTER_OFFSET, z: best.minZ + CELL_CENTER_OFFSET };
}

function pointInsideCell(position: XzPoint, corner: CellCorner): boolean {
  return (
    position.x >= corner.minX &&
    position.x < corner.minX + CELL_SIZE &&
    position.z >= corner.minZ &&
    position.z < corner.minZ + CELL_SIZE
  );
}

/**
 * Calculates the normalized movement direction vector in the XZ plane
 * based on the given camera forward direction and keyboard input.
 *
 * The function projects the forward vector onto the XZ plane and uses the WASD keys to
 * compute a composite movement vector. The result is normalized, so the player always moves
 * at a consistent speed regardless of simultaneous key presses or facing.
 *
 * @param forward - The camera's forward direction. Only the x and z components are considered.
 * @param keys - Which movement keys are held. Property names match {@link MOVE_KEY}.
 * @returns The normalized movement direction on the ground plane, or null when no movement key is held.
 *
 * @example
 * // Facing down -Z, pressing "d" (right)
 * walkDirection({ x: 0, y: 0, z: -1 }, { w: false, a: false, s: false, d: true });
 * // => { x: 1, z: 0 }
 *
 * // Facing +X, pressing "a" (left)
 * walkDirection({ x: 1, y: 0, z: 0 }, { w: false, a: true, s: false, d: false });
 * // => { x: 0, z: -1 }
 */
export function walkDirection(forward: XyzPoint, keys: MoveKeys): XzPoint | null {
  let fx = forward.x;
  let fz = forward.z;
  // Handle degenerate case: zero forward vector
  if (fx * fx + fz * fz < 1e-8) {
    fx = 0;
    fz = 1;
  } else {
    const length = Math.hypot(fx, fz);
    fx /= length;
    fz /= length;
  }
  const rightX = -fz;
  const rightZ = fx;
  let mx = 0;
  let mz = 0;
  if (keys[MOVE_KEY.FORWARD]) {
    mx += fx;
    mz += fz;
  }
  if (keys[MOVE_KEY.BACK]) {
    mx -= fx;
    mz -= fz;
  }
  if (keys[MOVE_KEY.RIGHT]) {
    mx += rightX;
    mz += rightZ;
  }
  if (keys[MOVE_KEY.LEFT]) {
    mx -= rightX;
    mz -= rightZ;
  }
  const length = Math.hypot(mx, mz);
  if (length === 0) return null;
  return { x: mx / length, z: mz / length };
}

export function resolveWalk(position: XzPoint, walkable: ReadonlySet<string>): XzPoint {
  for (const key of walkable) {
    const corner = parseCellKey(key);
    if (corner && pointInsideCell(position, corner)) {
      return { x: position.x, z: position.z };
    }
  }
  return clampToWalkable(position, walkable);
}

export function assertWorldVersion(world: { version: number }): void {
  if (world.version !== WORLD_VERSION) {
    throw new Error(
      `This world.json is from another version (${world.version}). This viewer reads version ${WORLD_VERSION}.`,
    );
  }
}

export function startLoadedWorld(
  payload: unknown,
  startScene: (world: World) => void,
  showMessage: (text: string) => void,
): void {
  const version =
    payload && typeof payload === "object" && "version" in payload ? Number(payload.version) : Number.NaN;
  try {
    assertWorldVersion({ version });
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "This world.json is from another version.");
    return;
  }
  startScene(payload as World);
}
