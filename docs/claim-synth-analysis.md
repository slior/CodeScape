# Automating ADR claims: analysis

This note reviews one round of automating sw3d's ADR claims. It covers ADRs 001 to 025, using both check functions and `[NNN.M]`-tagged specs. It records which claims were easy to automate, which were hard, and which could not be automated. It also records when a claim had to be narrowed, when the ADR text itself was wrong, and what carries over to other projects that use adr-fitness.

The main finding is that a claim's automatability depends mostly on where its evidence lives, not on how important the claim is. Every claim left at `status: none` fails for the same reason: its evidence is outside the repo model. Most narrowing happened because ADR prose describes a mechanism, while a check or test can only see the outcome.

## Easy to automate

- **Structural claims that name things the model records.** These cover package dependencies and versions, import boundaries, exports, entry statement kinds, calls, and values in JSON configs. Examples: 001, 002, 003.5–003.6, 004, 021.4, 022.5, 024.2, and 025.3–025.9. Each became a check of a few lines, and a `plan` overlay proved it could fail.
- **Behavior of a pure, deterministic function with a crisp output.** Examples: `roundCoord`, `serializeWorld` sorting, row packing, and portal placement (014.3, 015.5, 017, 018.3, 018.5, 018.6). Each became one small spec.

## Doable, with more work

- **Order and process claims**, such as "before", "journals each rename", or "parses through an in-memory host" (010.2, 018.4, 023.1, 023.4). These need instrumentation. Under ESM Jest, `jest.spyOn` cannot redefine module exports. What works is to import the real module first, register `jest.unstable_mockModule` with wrappers around it, and only then import the code under test.
- **Tie-break and boundary claims.** The input must actually hit the tie or the boundary. Two tests in this round first passed even when the rule they targeted was broken. The `roundCoord` test had no exact .5 case, so floating-point error hid a `Math.round` mutation. In the 017.6 test, the gap never decided whether a row broke. Breaking the code is what exposed both.
- **Semantic claims**, such as "touches the DOM" (021.3, 021.6). The claim first needs a definition, and then something that can decide it. Here the TypeScript checker decided it: a value-position identifier whose declarations are all in `lib.dom.d.ts`.
- **Type-level claims** (019.1). The Jest setup only transpiles (`isolatedModules`), so a type-only assertion always passes in Jest. Only `tsc` proves it. That is fine when the type-check is part of every run, but the proof has to say so.
- **Facts in non-JSON config**, such as `vite.config.ts` arguments or a `.cjs` Nx executor (021.5, 022.4). The model does not see these, so a spec has to parse the file (TypeScript AST) or run it with its side effects stubbed (`spawnSync` replaced).

## Not automatable, at least not cleanly

| Claims | Why |
| --- | --- |
| 003.3, 022.3, 025.10 (where test files live) | The model drops files that match `testGlobs`, so check functions cannot see tests. |
| 002.10, 003.2, 003.4 | The evidence is in `eslint.config.mjs`, `jest.preset.cjs`, or `jest.config.cjs`, which are not JSON or TypeScript source. |
| "The only writer of canonical world.json" (015.1 as first written) | A universal negative about runtime behavior. A test sees one path. |
| "Searches with A*" (018.2 as first written) | An internal mechanism. Only its consequences can be observed. |

The workaround in each case was a narrower claim, or a reason that names the missing evidence.

## When a claim needs narrowing

1. **It states a mechanism, but only the outcome is visible.** 018.2 now says "a shortest path, with ties following the north, east, south, west order" instead of "A*". 023.1 now covers the order of the file moves, because the journal is internal state and 023.2 already tests the restore.
2. **It is an "only" or "never" about runtime behavior.** 015.1 became a positive property: the published world.json is byte-identical to `serializeWorld`'s output. The structural uniqueness of `serializeWorld` was already covered by 004.4.
3. **It uses a vague verb**, such as "keeps", "touches", or "handles". The 025 claims now name the exports each file declares. 021.3 and 021.6 now define "touch the DOM".
4. **It bundles facts where only some can be proven, or it duplicates another claim.** 025.8 leaves "Three.js and the DOM in main.ts" to 021.6. 021.3 repeats 021.2's three-import part. 025.9 combines 025.1 and 025.2.
5. **It names the wrong layer.** 023.3 said publish "exits non-zero", but publish throws, and the CLI is what turns that into exit code 1.

The risk is that narrowing quietly weakens what the ADR intends. When part of a claim was dropped, the new statement or the report says where that part is covered, or why it is left out.

## When the ADR text should change

Change the ADR only when it is wrong, not when it is merely imprecise. Precise, checkable wording belongs in the sidecar statement, and the ADR stays readable prose. This round found three real inaccuracies:

- **ADR 013** says layout copies mass, but layout recomputes it.
- **ADR 022** says the viewer does not use `jest.preset.cjs`, but the stale `packages/viewer/jest.config.cjs` still loads it. Deleting that file is better than editing the ADR.
- **ADR 002** did not name the adr-fitness tool project. This one is already fixed.

Duplicate claims (021.2 and 021.3, 025.1/025.2 and 025.9) point to a sidecar authoring problem, not an ADR problem. Consolidate them.

## Lessons for adr-fitness users

- **Triage each claim by where its evidence lives.** If the evidence is in the model (imports, exports, calls, JSON config), write a check. If it is in runtime behavior, write a tagged spec. If it is in neither, use `llm` or `none` and name the missing evidence in the reason. In this round, that triage predicted the outcome of every claim.
- **Write claims as observable statements that name things**: a file, a symbol, a config key, a value. For example, "X declares Y" or "no module outside P imports Q". Avoid mechanism words and unbounded "only" or "never" about behavior.
- **Prove every check and test can fail.** For checks, a `plan` overlay with declared changes is a cheap way to break the model. For tests, break the code in a scratch copy and run only the tagged test. Without this step, two tests that could never fail and one type test that Jest alone cannot fail would have shipped.
- **A spec tag is not proof.** Meta-check 7 confirms that a test title carries `[NNN.M]`, not that the test asserts the claim. Review is still needed.
- **Shared helpers change the `checksHash` of every ADR whose check file imports them.** That is correct, but it adds noise to diffs.

## Gaps in the engine

- The model does not include non-JSON configs (`.cjs`, `.mjs`) or call arguments, so configuration written as code is invisible to checks.
- Check functions cannot see test files, so claims about test layout cannot be checks.
- Inside the check sandbox, an exported check that calls another exported check in the same file fails (`exports` is undefined). Workaround: put the logic in a local function and have both exports call it.
- `rehash` re-wraps YAML statements it did not need to change, which creates unrelated diffs in other sidecars.
- Fixed in this round: with a references-only (solution) tsconfig and `moduleResolution: Bundler`, every relative import came out unresolved. Any TypeScript project-references repo would have hit this.

## What is sw3d-specific, and what generalizes

**sw3d-specific:**

- sw3d is unusually easy to automate. Its design is deterministic (canonical JSON, explicit tie-breaks, fixed layout constants), so most behavior claims became crisp specs. An ADR set about process or team choices would end up with far more `llm` or `manual` claims.
- The tooling friction is local: ESM Jest with `isolatedModules`, Vitest only in the viewer, Nx hanging in the agent VM, and macOS-only native binaries in `node_modules`.

**Generalizes to any repo:** the triage by evidence location, the five narrowing rules, the requirement that every check and test can fail, and the engine gaps above.

**Generalizes to TypeScript repos:** using the compiler as the oracle for semantic boundaries, such as "no DOM here" or "no runtime import of this package", and the ESM mocking recipe for order claims.
