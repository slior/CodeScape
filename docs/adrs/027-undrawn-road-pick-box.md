# 027 - Pick a road with an undrawn box

## Status

Accepted on 2026-12-18.

Depends on:

- [020 - Draw one courtyard at a time](020-one-courtyard-viewer.md)
- [021 - Build the viewer with Vite and Three.js](021-vite-and-three.md)

## Context

[020 - Draw one courtyard at a time](020-one-courtyard-viewer.md) draws the current courtyard's edges. A drawn road slab is thin. An aim that misses the slab by a little would miss the road. [021 - Build the viewer with Vite and Three.js](021-vite-and-three.md) builds those meshes in `main.ts`.

The ray already skips a mesh whose `visible` flag is false. A pick volume that is hidden would never be hit. A pick volume that writes color or depth would cover the road or the block behind it.

## Decision

Each non-zero segment of a road or a portal line is two meshes. Both store the edge id. Neither has a wall or roof role.

- The drawn slab keeps the edge color and the width that follows the edge weight.
- The pick box uses `EDGE_PICK_WIDTH` (`1`) and `EDGE_PICK_HEIGHT` (`0.06`). It shares the slab's rotation and horizontal center. Its vertical center is the slab's center, `EDGE_THICKNESS / 2`.
- The pick box stays `visible: true`. Its material writes neither color nor depth.
- `EDGE_PICK_HEIGHT` is greater than zero and strictly less than `EDGE_THICKNESS` (`0.12`), so the top of the pick box sits below the top of the drawn slab.
- `EDGE_PICK_WIDTH` is less than `CELL_SIZE` (`2`).
- A zero-length segment adds neither mesh.
- `hitId` returns the id of the nearest visible hit whose `userData.id` is a string. That id may belong to a node or to an edge. A nearer block or road face wins over a pick box behind it.

## Consequences

- An aim can land on a road without the pick box covering the drawn slab.
- `hitId` is no longer a node-only result. A caller that treats every returned id as a node will mis-handle a road.
- Changing the pick height above the slab top lets the invisible box steal a hit from the visible road.
- Courtyard rebuild must dispose the pick box with the slab. Leaving it in the scene would keep a stale edge id.
