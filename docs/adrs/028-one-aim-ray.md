# 028 - Aim click and entry with one ray

## Status

Accepted on 2026-12-18.

Depends on:

- [020 - Draw one courtyard at a time](020-one-courtyard-viewer.md)
- [026 - Draw the aim mark as an HTML overlay](026-html-aim-overlay.md)
- [027 - Pick a road with an undrawn box](027-undrawn-road-pick-box.md)

## Context

[020 - Draw one courtyard at a time](020-one-courtyard-viewer.md) says Enter uses the aim mark, and that there is no aim while the pointer is over the breadcrumb or the panel. [026 - Draw the aim mark as an HTML overlay](026-html-aim-overlay.md) draws that mark. [027 - Pick a road with an undrawn box](027-undrawn-road-pick-box.md) lets the ray return an edge id.

The mark, a click, and Enter have to name the same hit. If a click still used the raw cursor while the pointer was locked, the panel would disagree with the mark at the center of the view.

## Decision

Click, Enter, scroll-up, and the mark use one aim ray.

- `aimSource` returns `none` while the pointer is over the breadcrumb or the panel. Otherwise it returns `pointer` while the view is overhead or the pointer is free, and `center` while the pointer is locked on the street. A locked pointer during overhead still yields `pointer`.
- While the source is `center`, the ray starts at the view center. While the source is `pointer`, the ray starts at the pointer. Until the first pointer move, that point is the canvas center.
- While the source is `none`, the mark hides, a click selects nothing, and Enter does nothing.
- A click selects the id from that ray. The panel looks up a node. An edge id is not a node, so the panel hides.
- Enter, or a wheel notch upward, passes that same id to `enterTarget`. An edge id cannot be entered. `enterTarget` itself stays as [020 - Draw one courtyard at a time](020-one-courtyard-viewer.md) defines it.
- Enter and scroll-up stay ignored during a courtyard glide.
- The panel does not use the aim label. Its heading stays the selected node's `name`.

## Consequences

- The name above the mark, the panel, and the courtyard Enter opens all come from the same hit.
- A locked click no longer reads the frozen cursor position. It uses the view center.
- A road can be aimed at and named. Selecting it still leaves the panel closed, because the id is not a node.
- A change that gives click or Enter its own ray will make the mark and the action disagree.
