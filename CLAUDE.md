# CLAUDE.md

Guidance for Claude Code in this repository. `AGENTS.md` is the canonical source map and command reference; it is imported below so it stays the single source of truth. This file adds what AGENTS.md does not cover: ADRs, the `adr-fitness` tool, and working conventions.

@AGENTS.md

## What this repo is

sw3d turns a TypeScript source folder into a walkable 3D "code city" in the browser. Pipeline: `parser-typescript` → `compose` → `layout` → `world.json` (via `@sw3d/model`) → `viewer` (Vite + Three.js). `analyze` is the `codescape` CLI (`snapshot`, `view`) and the only package that touches the filesystem. User guide: `README.md`.

Fitness checks against the architecture decision records in `docs/adrs/` use the published `adr-fitness` package.

## Commands (run from repo root)

```bash
npm install
npx nx build <project>        # model, parser-typescript, compose, layout, analyze, viewer
npx nx test <project>         # Jest; extra args after --, e.g. -- --testPathPattern=ids
npx nx test viewer --testPathPattern=helpers.spec.ts   # Vitest via custom executor
npx nx typecheck <project>
npx nx lint <project>
npm run test-all              # every project's tests, then ADR typecheck, then the adr-fitness check
npm run fitness               # adr-fitness check
npm run typecheck:adrs        # tsc --noEmit -p docs/adrs/checks/tsconfig.json
```

Try the app end to end:

```bash
npx nx build analyze          # also builds the viewer
codescape snapshot <folder> --out /tmp/sw3d-out --open
```

`--out` must be outside the analyzed folder.

## Architecture decision records

- `docs/adrs/NNN-*.md` are the ADRs (001–030). `docs/adrs/index.md` lists them with their dependencies. Read the relevant ADRs before a structural change.
- Each ADR has a sidecar `NNN-*.fitness.yaml` listing claims (`NNN.M`), each `automated` (`check:` function or `spec: true`), `llm`, `manual`, `none`, or `superseded`, plus `decisionHash` and `checksHash`.
- Check functions live in `docs/adrs/checks/NNN.ts` (shared code in `helpers.ts`). They import types only from `adr-fitness` and must not import `@sw3d/*`.
- Spec-backed claims are proven by tests whose `it`/`test` title contains the claim id in brackets, e.g. `it("[007.1] writes the byte length ...")`. Keep those tags when renaming tests.
- If you edit an ADR's Decision section or any file in `docs/adrs/checks/`, run `npm run fitness:rehash` and commit the sidecar change with it. A stale hash fails `check`.
- A failing claim is fixed in code, or its status is changed with a reason. There is no baseline file.

## adr-fitness package

- Root devDependency `adr-fitness` is pinned to `0.1.0`. Run the installed executable: `npx adr-fitness <check|rehash|plan> ...`, or the scripts `npm run fitness`, `npm run fitness:rehash`, and `npm run fitness:plan -- <plan>`.
- `check [root]`: meta-checks, then runs check functions in isolated `node:vm` contexts against a repo model. Exit 0 pass, 1 failure, 2 unreadable input/config.
- `plan <plan.md> [root]`: applies the plan's declared-changes block to the repo model and runs the checks on that overlay (JSON report).
- Config: `adr-fitness.config.json` at the repo root.
- Check functions import types only from `adr-fitness` and must not import `@sw3d/*`.
- Package docs live in the installed package and in `https://github.com/slior/adr-fitness`.

## Plans and specs

- Design specs and implementation plans go in `docs/superpowers/specs/` and `docs/superpowers/plans/`. That directory is gitignored (local only).
- Every implementation plan must contain exactly one fenced block with info string `adr-fitness` declaring structural changes, or `changes: none` (see `.cursor/rules/adr-fitness-plans.mdc`). `adr-fitness plan` exits 1 without it.
- Cursor skills in `.cursor/skills/` describe the house workflows; follow them when asked for the matching task: `record-decisions` (plan → ADR + sidecar), `review-plan`, `review-cycle`, `document-package` (refresh `docs/<package>-design.md`), `code-cleanup`.

## Conventions

- TypeScript ESM (`module: NodeNext`), strict, with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Relative imports use the `.js` extension.
- Source in `src/`, tests as `*.spec.ts` beside the source. Jest for Node packages, Vitest for the viewer only.
- Respect package boundaries (ADR 001, 025): `model` does no I/O; parser, compose, layout are pure; only `analyze` touches the filesystem; viewer never imports a parser; only `viewer/src/main.ts` imports Three.js at runtime or touches the DOM. Package entry `index.ts` files only re-export.
- Output must be deterministic; `serializeWorld` is the only writer of `world.json` (ADR 015).
- Exported types and functions carry JSDoc. Prefer named constants over magic strings and numbers.
- After changing a package, update its `docs/<package>-design.md` if the described modules, types, or flow changed.
- Before finishing a change, run the affected project's `test`, `typecheck`, and `lint`, then `npm run fitness`.
- Don't commit unless asked. `todo.md` holds known follow-ups and deviations.
