# Viewer

`@sw3d/viewer` is a browser app. Vite builds `index.html` and `src/main.ts` into `packages/viewer/dist`. The page fetches `./world.json` and draws one courtyard of a code city at a time. `src/index.ts` exports nothing. Other packages use the built files.

The source splits into four modules:

| Module | Role |
| --- | --- |
| `types.ts` | Shared constants and small types. No behavior. |
| `helpers.ts` | World queries, version check, and walk math. No DOM and no Three.js. |
| `scene.ts` | Courtyard geometry and walkable cells for one parent node. No Three.js. |
| `main.ts` | Page startup, Three.js drawing, input, and the frame loop. |

`index.html` is the page shell those modules read.

## External dependencies

```mermaid
flowchart LR
  analyze["@sw3d/analyze"]
  browser["Browser"]
  viewer["@sw3d/viewer"]
  model["@sw3d/model"]
  three[/three/]
  vite[/vite/]
  vitest[/vitest/]
  threeTypes[/"@types/three"/]
  worldFile["world.json"]

  analyze -->|"copies dist into the snapshot"| viewer
  browser -->|"loads index.html and viewer.js"| viewer
  analyze -->|"writes"| worldFile
  viewer -->|"fetches ./world.json"| worldFile
  viewer -->|"reads World, Node, Edge"| model
  viewer -->|"draws the courtyard"| three
  viewer -->|"bundled by"| vite
  viewer -->|"unit tests"| vitest
  viewer -->|"compile-time types"| threeTypes

  style viewer fill:#cfe8ff,stroke:#7eb6e6
```

The light blue rectangle is `@sw3d/viewer`. Parallelograms are third-party libraries. Arrows point from the package that needs something to the thing it needs. `@sw3d/analyze` and the browser are incoming. Everything to the right of the viewer is outgoing.

### Outgoing

**`@sw3d/model`** (runtime). The viewer reads a `World`: its `version`, `nodes`, and `edges`. Node pose, kind, parent, name, and path become footprints and walk limits. Edge kind, weight, endpoints, and polyline become the lines on the ground. That finished document is the only model data this package uses.

**`three`** (runtime, `0.170.0`). `main.ts` uses it for the WebGL renderer, scene, perspective camera, lights, box meshes for footprints and edges, unlit planes and a sprite with canvas textures for name signs, raycaster, and frame clock. `scene.ts` and `helpers.ts` stay free of Three.js so layout math can be tested without a GPU.

**`vite`** (build). Bundles the page into `dist/index.html` and `dist/assets/viewer.js`. `base: "./"` makes those asset URLs relative, so the same files work when analyze copies them into a snapshot directory.

**`vitest`** and **`@vitest/coverage-v8`** (test). Run the unit tests for `helpers.ts` and `scene.ts`, and `main.spec.ts`, which imports `main.ts` and calls `removeDrawnMeshes`, `hitId`, `setSignVisibility`, `addEdge`, and `requestPointerLock`. `main.ts` boots the page only when `typeof document !== "undefined"`, so a Node test can import it without fetching the world. The Nx `test` target invokes Vitest through the local executor in `packages/viewer/executors`.

**`@types/three`** (compile). TypeScript definitions for the `three` import. They are not shipped in the browser bundle.

### Incoming

**`@sw3d/analyze`**. It does not import viewer source. `snapshot` copies `packages/viewer/dist` (`index.html` and `assets/`) into the output directory and writes `world.json` next to them. `view` serves that directory over HTTP. The analyze test and build targets depend on `viewer:build`.

**Browser.** Loads the built page and runs `main.ts`. The page then requests `./world.json` from the same directory.

**`world.json`.** The document the page draws. Analyze writes it with the model serializer. The viewer only checks that `version` is `1` and then treats the payload as a `World`.

## Components

The package has no classes. Behavior sits in functions. The named types below are the data those functions pass around.

```mermaid
flowchart TB
  World["World (@sw3d/model)"]
  Node["Node"]
  Edge["Edge"]
  ThreeTypes["PerspectiveCamera, Scene, WebGLRenderer"]

  XzPoint["XzPoint"]
  XyzPoint["XyzPoint"]
  MoveKeys["MoveKeys"]
  Keys["Keys"]
  ViewerShell["ViewerShell"]
  StreetStage["StreetStage"]
  NodeKind["NodeKind"]
  EdgeKind["EdgeKind"]
  FootprintKind["FootprintKind"]
  EdgeEnd["EdgeEnd"]
  FootprintMesh["FootprintMesh"]
  EdgeMesh["EdgeMesh"]
  SceneGraph["SceneGraph"]
  NameSign["NameSign"]
  SignFace["SignFace"]
  WallSignPose["WallSignPose"]
  RoofSignPose["RoofSignPose"]
  wallSignPoses["wallSignPoses"]
  roofSignPose["roofSignPose"]
  SignRole["SignRole"]
  CellCorner["CellCorner"]

  World --> Node
  World --> Edge
  NodeKind --> Node
  EdgeKind --> Edge
  FootprintKind --> NodeKind
  Keys --> MoveKeys
  XyzPoint --> XzPoint
  FootprintMesh --> FootprintKind
  EdgeMesh --> EdgeKind
  EdgeMesh --> XzPoint
  SceneGraph --> FootprintMesh
  SceneGraph --> EdgeMesh
  SceneGraph --> NameSign
  wallSignPoses -->|"consumes"| NameSign
  wallSignPoses -->|"returns"| WallSignPose
  roofSignPose -->|"consumes"| NameSign
  roofSignPose -->|"returns"| RoofSignPose
  SignFace --> WallSignPose
  CellCorner --> XzPoint
  StreetStage --> ThreeTypes
```

`StreetStage` is the only viewer type that depends on Three.js. `CellCorner` is private to `helpers.ts`. `NameSign` is the id, text, and block box for one block. `wallSignPoses` places four plaques on its faces. `roofSignPose` places one sprite at the roof center. `SignRole` is `wall` or `roof` on `userData`.

### `types.ts`

Holds the numbers, key names, colors, DOM selectors, and small structures the other modules share.

| Type or constant group | Responsibility |
| --- | --- |
| `XzPoint`, `XyzPoint` | A ground position, and the same position with height. |
| `MoveKeys`, `Keys` | Which WASD keys are held. `Keys` adds sprint. |
| `ViewerShell` | The DOM nodes `main.ts` reads and updates: canvas, detail panel, breadcrumb, aim overlay, and aim label. |
| `StreetStage` | The Three.js renderer, scene, and camera for one running view. |
| `NodeKind`, `EdgeKind` | The kind strings stored on a world document: city, district, building, box, portal, road. |
| `FootprintKind` | Node kinds drawn as courtyard blocks. The city is the ground, so it is left out. |
| `EdgeEnd` | Which end of an edge a panel row names: `to` for "depends on", `from` for "used by". |
| Movement and camera constants | Walk and sprint speed, eye height, field of view, look sensitivity, pitch limit, and the longest frame step. |
| Courtyard constants | Glide duration, overhead camera height, street cell size, edge thickness, and colors. |
| Aim constants and types | `AIM_MARK_PX`, `AIM_LABEL_GAP_PX`, `AIM_CLASS`, `AIM_SOURCE` (`center`, `pointer`, `none`), `LOCK_INTERACTION`, `LockMemory`, `LockTransition`, `AimRect`, `AimPoint`, `AimCue`, `EDGE_PICK_WIDTH`, and `EDGE_PICK_HEIGHT`. |
| Name-sign constants | Wall height `1.2`, roof gap `2`, wall offset `0.05`, fit fraction `0.8`, plaque `#0e1116`, glyph color `#f4f6f8`, and roles `wall` and `roof`. |
| `WORLD_VERSION`, `WORLD_URL` | The document version this build can load, and the relative URL it fetches (`./world.json`). |
| `VIEW_ELEMENT`, `MOVE_KEY`, `ACTION_KEY` | CSS selectors and keyboard keys, so those strings live in one place. |

### `helpers.ts`

Answers questions about a `World` and about where a step on the ground is allowed to land.

| Function | Responsibility |
| --- | --- |
| `startLoadedWorld` | Reads `version` from the fetched JSON. On a match, calls `start` with the payload as a `World`. On a mismatch, shows the version message and stops. |
| `assertWorldVersion` | Throws when `version` is not `WORLD_VERSION`. |
| `breadcrumb` | Walks `parentId` links from the current courtyard up to the city and returns the names, root first. |
| `incidentEdges` | Splits edges that touch a node into `dependsOn` (this node is `from`) and `usedBy` (this node is `to`). |
| `enterTarget` | Returns a hit id only when that node is a district or building and a direct child of the current courtyard. |
| `aimCue` | Names the node or edge under the aim. A district or portal uses `packageName` when that property is present, otherwise `name`. A road label names both ends. A blank name or a missing end leaves the label empty. `enterable` is true only when `enterTarget` accepts the id. |
| `aimSource` | Returns `none` while the pointer is over the breadcrumb or the panel. Returns `pointer` while overhead or while the pointer is free. Returns `center` while the pointer is locked on the street. |
| `pointerLockTransition` | Decides whether to request pointer lock and what lock memory to store. Entering overhead remembers whether the canvas held the lock. Leaving overhead with `V` requests the lock only when that memory was held. A courtyard glide requests nothing and clears the memory. A click requests the lock only on the street when it is not already held. |
| `showStepInCircle` | True when the aim can be entered and the camera is not gliding. |
| `labelBelowAim` | True when the name would leave the top of the window, so the label flips below the mark. |
| `aimClientPoint` | The pointer position when the source is `pointer` and a pointer position is known. Otherwise the center of the canvas rect, including when the source is `none`. |
| `walkDirection` | Turns the camera's horizontal facing plus WASD into one normalized ground vector. Returns null when no move key is held. |
| `resolveWalk` | Keeps a proposed ground position when it sits inside a walkable cell. Otherwise snaps it to the nearest walkable cell center. |
| `clampToWalkable` | Picks that nearest cell center. Throws when the walkable set is empty. |
| `CellCorner` | Private parse of a `"x,z"` cell key into the cell's minimum corner. |

`scene.ts` calls `clampToWalkable` when placing the camera just outside a courtyard it is leaving.

### `scene.ts`

Turns one parent node of a `World` into data `main.ts` can draw and walk. It does not create Three.js objects.

| Type or function | Responsibility |
| --- | --- |
| `FootprintMesh` | One child block: id, kind, name, path, and the pose box (x, z, width, depth, height). |
| `EdgeMesh` | One dependency line in the current courtyard: endpoints, kind, weight, and the ground polyline. |
| `NameSign` | One block's id, display name, and box. `x` and `z` are the minimum corner. `height` is the roof. |
| `WallSignPose` | Center, yaw, and world size of one wall plaque. |
| `RoofSignPose` | Center and world size of the overhead roof sprite. |
| `wallSignPoses` | Four poses, south then north then east then west, centered at eye height and fitted to that face. |
| `roofSignPose` | Sprite center `SIGN_GAP` above the roof center, fitted inside `0.8` of the roof. |
| `SceneGraph` | The footprints, edges, and name signs for a single `parentId`. |
| `createSceneGraph` | Collects children of `parentId` as footprints (skipping a nested city) and edges whose `parentId` matches. Fills `signs` with each district, building, box, and portal whose name is not blank. |
| `walkableCellKeys` | Every `CELL_SIZE` square inside the parent pose that does not overlap a district, building, or box. Portals stay walkable. Keys are `"x,z"` of the cell's minimum corner. |
| `southRimStart` | Eye-height point on the southernmost walkable cell, closest to the parent's horizontal center. Used when entering a courtyard. |
| `outsideChildSpot` | Eye-height point just south of a child, snapped onto a walkable cell of the parent. Used when leaving that child. Falls back to `southRimStart` when the child is missing or the parent has no walkable cells. |

`main.ts` draws `footprints`, `edges`, and `signs`.

### `main.ts`

Owns the running session after the world has loaded. It is the only module that touches the DOM and Three.js.

| Piece | Responsibility |
| --- | --- |
| `boot` | Fetches `WORLD_URL`. Shows a message and stops on a failed response or a network error. Otherwise hands the JSON to `startLoadedWorld`. |
| `readViewerShell` | Looks up the elements in `index.html` and fails if one is missing or the wrong element type. Sets `--aim-mark-px` and `--aim-label-offset-px` on the aim element from `AIM_MARK_PX` and `AIM_LABEL_GAP_PX`. |
| `createStreetStage` | Builds the renderer, dark scene, perspective camera, ambient light, and sun. |
| `start` | Session state: current courtyard (`parentId`), selection, walkable cells, overhead flag, glide flag, yaw, pitch, held keys, pointer position, and whether the pointer was locked before overhead. Wires input and the animation loop. |
| `rebuild` | Calls `removeDrawnMeshes`, asks `createSceneGraph` and `walkableCellKeys` for the current parent, adds footprint, sign, and edge meshes, and refreshes the breadcrumb and panel. |
| `removeDrawnMeshes` | Exported. Removes every scene child that is not a light. Disposes every removed mesh's geometry and material, including footprints, edge slabs, and pick boxes. Shared sign textures are disposed once. Shared sprite geometry remains. Lights stay. `main.spec.ts` calls it. |
| `addFootprint`, `addNameSign`, `addEdge` | Turn a footprint, name sign, or edge into scene objects. Footprints and sign meshes store node ids. Edge slabs and pick boxes store edge ids. Only signs have `wall` or `roof` roles. `addNameSign` paints one canvas and shares it across four unlit wall planes and one roof sprite. Walls start visible. The roof sprite starts hidden. `addEdge` widens the visible slab by edge weight and adds a wider pick box that is `visible: true` with `colorWrite: false` and `depthWrite: false`, and shorter than the slab. |
| `setSignVisibility` | Exported. Shows wall plaques and hides roof sprites on the street. Overhead does the reverse. |
| `hitId` | Exported. The nearest visible hit whose `userData.id` is a string, which may be a node id or an edge id. A hidden sign is skipped. |
| `requestPointerLock` | Exported. Calls `requestPointerLock` on an element and swallows a rejected promise, so a denied lock leaves the free aim in place. |
| Aim refresh | Each frame, after walking and before render, shows or hides the aim mark. The mark sits at the view center while the pointer is locked on the street, and follows the pointer otherwise. It hides while the pointer is over the breadcrumb or the panel. The label names the hit. A circle means the district or building can be entered, and that circle is suppressed during a glide. The label flips below the mark when it would leave the top of the window. |
| Panel and breadcrumb | The panel shows the selected child's name, kind, path, and the two edge lists. An edge id is not a node, so selecting a road or portal line hides the panel. The breadcrumb is one button per ancestor; clicking an ancestor leaves toward that courtyard. |

`index.html` supplies the canvas (`#view`), the detail panel, the breadcrumb nav, the aim mark and label (`#aim`, `#aim-label`), and the full-screen version message. Those ids match `VIEW_ELEMENT`. The aim overlay does not receive pointer events. The canvas hides the system cursor.

## Flows

### Load the world

The browser loads the page, which runs `boot`. `boot` fetches `./world.json`. A bad status or a thrown fetch error calls `showVersionMessage`, which reveals `#version-message` and hides the canvas.

On a successful response, `startLoadedWorld` checks `version`. A value other than `1` shows the version message and returns. A matching version calls `start` with the payload as a `World`.

```mermaid
sequenceDiagram
  actor Browser
  participant Main as main
  participant Helpers as helpers
  participant Scene as scene
  participant Three as three

  Browser->>Main: load page
  Main->>Browser: GET ./world.json
  Browser-->>Main: JSON payload
  Main->>Helpers: startLoadedWorld
  Helpers->>Helpers: assertWorldVersion
  Helpers->>Main: start(world)
  Main->>Main: read shell, require a city node
  Main->>Three: createStreetStage
  Main->>Scene: southRimStart, createSceneGraph, walkableCellKeys
  Scene-->>Main: camera spot, footprints, edges, signs, cells
  Main->>Three: add meshes, name signs, and start the frame loop
```

`start` looks up the shell and the city node. A world with no city shows a message and returns. Otherwise it creates the street stage, places the camera with `southRimStart` of the city, and calls `rebuild`.

### Draw the current courtyard

`rebuild` removes every scene child that is not a light. `createSceneGraph` keeps nodes whose `parentId` is the current courtyard and turns each non-city child into a `FootprintMesh`. Edges with the same `parentId` become `EdgeMesh` values. `addFootprint` colors each block from `FOOTPRINT_COLOR` and stores the node id. `addEdge` colors a portal edge purple and a road edge amber, widens the visible slab by the edge weight, and stores the edge id on that slab and on a wider pick box. The pick box is `visible: true`, writes neither color nor depth, and is shorter than the slab, so a ray hits the drawn slab first when both overlap. `addNameSign` paints `node.name` once onto an opaque plaque. Four unlit planes carry that plaque, one on each wall, centered at eye height and turned outward. One sprite carries the same plaque at the roof center, sized to fit the roof, and stays hidden on the street. Sign meshes store the node id and a `wall` or `roof` role. Rebuilding the courtyard disposes every removed mesh's geometry and material, including footprints, edge slabs, and pick boxes. Shared sign textures are disposed once. Shared sprite geometry remains. `walkableCellKeys` replaces the set used by walking.

The breadcrumb is rebuilt from `chainIds` (ids) and `breadcrumb` (names). The panel is hidden until a selected node is still a child of this courtyard.

### Walk

Each frame, the loop reads the clock and caps the step at `MAX_FRAME_SECONDS`. When the view is on the street, no glide is running, and a move key is held, `stepStreetMotion` runs:

1. Read the camera's facing vector.
2. `walkDirection` combines that facing with WASD into one ground vector.
3. Scale by walk speed, or sprint speed while Shift is held.
4. `resolveWalk` accepts the new point if it lies in a walkable cell, or snaps it to the nearest cell center.
5. Write x and z onto the camera and set y to `EYE_HEIGHT`.

The loop then refreshes the aim mark and renders the scene. Overhead view and the courtyard glide both skip the walk step, so the camera does not walk during those modes. The aim refresh still runs.

### Look

A click on the canvas requests pointer lock only while the view is on the street and the pointer is not already locked. A click while overhead does not request the lock. While the pointer is locked, the view is on the street, and no glide is running, mouse movement changes yaw and pitch. Pitch is clamped so the camera cannot look straight up or straight down. Yaw and pitch are written with rotation order `YXZ`, so the two axes stay independent. While the pointer is locked on the street, the aim mark stays at the center of the view. While the pointer is free, or the view is overhead, the mark follows the pointer. While the pointer is over the breadcrumb or the panel, the mark hides.

### Select a block

A click raycasts along the current aim. While the pointer is locked on the street, that ray starts at the view center. While the pointer is free, or the view is overhead, it starts at the pointer. While the pointer is over the breadcrumb or the panel, there is no aim and the click selects nothing. `hitId` returns the nearest hit whose object is visible and whose `userData.id` is a string. That id may belong to a node or to an edge. Three.js 0.170's raycaster does not skip a hidden object, so `hitId` does. A wall plaque, the roof sprite, and the block share a node id, so clicking a visible sign selects the block. A road or portal line is hit through its slab or its undrawn pick box. `renderPanel` loads a node and calls `incidentEdges`. "Depends on" lists the other end of edges that leave the node. "Used by" lists the other end of edges that arrive. A portal's label prefers `packageName`. An edge id is not a node, so clicking a road, a portal line, or empty space hides the panel. The aim label is separate: `aimCue` names a district or portal with `packageName` when that property is present, and a road with both ends.

### Enter a courtyard

Enter, or a wheel notch upward, uses the same aim ray as the mark. While the pointer is locked on the street, that ray passes through the view center. While the pointer is free, or the view is overhead, it follows the pointer. While the pointer is over the breadcrumb or the panel, or a glide is running, Enter and scroll-up do nothing. `enterTarget` accepts the hit only when it is a district or building inside the current courtyard. The step-in circle is drawn only when that is true and the camera is not gliding. `southRimStart` of that child is the landing spot. `easeTo` moves the camera there over `EASE_DURATION_MS` with a smoothstep. At the end it sets `parentId` to the child, clears the selection, rebuilds the courtyard, and plants the camera on the street facing.

A second enter or wheel event during a glide is ignored.

### Leave a courtyard

Escape, a wheel notch downward, or a breadcrumb button calls `goToAncestor`. The target must sit strictly above the current courtyard in the parent chain. The landing spot is `outsideChildSpot`: just south of the courtyard being left, clamped onto a walkable cell of the ancestor. The same glide runs, then `rebuild` draws the ancestor. Leaving the city does nothing, because the city has no parent.

### Overhead

`V` toggles a top-down camera. The first press stores whether the canvas holds pointer lock, stores the street position, yaw, and pitch, then releases pointer lock and moves the camera above the center of the current parent, high enough to see the courtyard, pitched straight down. It hides the wall plaques and shows each block's roof sprite. The next press restores the stored street pose, hides the roof sprites, and shows the wall plaques. It requests pointer lock again only when the lock was held before overhead began. Walking and mouse look stay off while overhead is on. Entering or leaving a courtyard also clears the overhead flag before the glide. That glide clears the remembered lock without requesting it. `rebuild` runs with overhead off, so new signs start as visible wall plaques and a hidden roof sprite.
