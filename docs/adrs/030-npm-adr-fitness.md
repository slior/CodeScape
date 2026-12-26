# 030 - Consume adr-fitness as an npm package

## Status

Accepted on 2026-12-20.

Depends on:

- [002 - Build the repo as an npm and Nx TypeScript workspace](002-npm-nx-typescript-workspace.md)

## Context

[002 - Build the repo as an npm and Nx TypeScript workspace](002-npm-nx-typescript-workspace.md) builds the pipeline with npm and Nx. Fitness checks against the records in `docs/adrs/` need a CLI and a check-author type contract. Those checks belong with this repository. The engine that runs them does not.

## Decision

The root package lists `adr-fitness` in `devDependencies` at the exact version `0.1.0`.

The installed package supplies the `adr-fitness` executable and the `"adr-fitness"` type export that check files import.

Root `package.json` scripts are:

- `fitness`: `adr-fitness check`
- `fitness:rehash`: `adr-fitness rehash`
- `fitness:plan`: `adr-fitness plan`
- `typecheck:adrs`: `tsc --noEmit -p docs/adrs/checks/tsconfig.json`

`typecheck:adrs` typechecks `docs/adrs/checks/` against the installed package.

This repository owns `docs/adrs/`, the fitness sidecars, `docs/adrs/checks/`, and `adr-fitness.config.json`.

## Consequences

- A clean install must resolve `adr-fitness@0.1.0` before `npm run fitness` can run.
- Check-module type errors show up in `npm run typecheck:adrs`. The engine transpiles check files and does not typecheck them.
- Changing the pinned package version is a deliberate root `package.json` edit.
