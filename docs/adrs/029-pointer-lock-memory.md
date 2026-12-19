# 029 - Remember pointer lock across the top-down view

## Status

Accepted on 2026-12-18.

Depends on:

- [020 - Draw one courtyard at a time](020-one-courtyard-viewer.md)
- [021 - Build the viewer with Vite and Three.js](021-vite-and-three.md)
- [028 - Aim click and entry with one ray](028-one-aim-ray.md)

## Context

[020 - Draw one courtyard at a time](020-one-courtyard-viewer.md) uses mouse look while the pointer is locked, and `V` to toggle the top-down view. Pointer lock hides the system cursor and freezes the client coordinates. [028 - Aim click and entry with one ray](028-one-aim-ray.md) follows the pointer while the view is overhead, so the top-down view cannot keep the lock.

The person may have entered the top-down view with the pointer free. Restoring lock on every return to the street would capture a mouse they had not captured.

## Decision

The page remembers whether the canvas held pointer lock when the top-down view began.

- Entering the top-down view stores whether the canvas holds pointer lock, then calls `document.exitPointerLock()`. It does not request lock.
- Leaving the top-down view with `V` requests pointer lock only when that stored state says the canvas held it. The stored state is then cleared.
- Leaving the top-down view by starting a courtyard glide requests nothing and clears the stored state.
- A click requests pointer lock only when the view is not overhead and the canvas does not already hold lock. The stored state is left unchanged.
- `requestPointerLock` calls the element's request. When that call returns a promise, a rejection is caught. A denied request leaves free aim in place.
- `main.ts` performs the lock request and the release. The decision of whether to request lock is a pure function of the interaction, whether the view is overhead, whether lock is held, and the stored state.

## Consequences

- The top-down mark can follow the pointer, because lock is released before that view starts.
- A person who opened the top-down view with a free pointer gets a free pointer back when they press `V` again.
- A glide out of the top-down view does not capture the mouse. The next street click can request lock again.
- A browser that denies the lock request does not leave an unhandled rejection, and the free aim stays usable.
