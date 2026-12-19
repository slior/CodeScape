# 026 - Draw the aim mark as an HTML overlay

## Status

Accepted on 2026-12-18.

Depends on:

- [021 - Build the viewer with Vite and Three.js](021-vite-and-three.md)

## Context

[021 - Build the viewer with Vite and Three.js](021-vite-and-three.md) makes `index.html` the page shell and keeps the DOM and Three.js in `main.ts`. The page needs a mark that stays visible when the aim hits nothing, and a name that stays as sharp as the panel text.

A sprite parented to the camera would put that mark in the scene. Picking would then have to ignore it, and the name would be a canvas texture.

## Decision

The aim mark and its name are HTML in `index.html`.

- The shell contains `#aim`, `#aim-mark`, and `#aim-label`. The mark starts hidden.
- `#aim` does not take pointer events. Clicks, wheel events, and hit testing reach the canvas, the panel, and the breadcrumb as if the overlay were absent.
- The canvas hides the system cursor. The drawn mark is the pointer over the canvas.
- `main.ts` reads `#aim` and `#aim-label` through the page shell. Runtime code changes the mark by toggling classes on `#aim`. It does not look up `#aim-mark`.
- The mark is not a Three.js object. It is not added to the scene and not parented to the camera.
- `helpers.ts` does not draw the mark and does not touch the DOM.

## Consequences

- A miss still shows the plus. The overlay does not depend on a mesh under the ray.
- The name uses the page's own text, not a texture painted for the scene.
- A change that moves the mark into the scene has to change picking, the shell, and the rule that only `main.ts` touches the DOM.
- Tests can read `index.html` and check the overlay without starting a renderer.
