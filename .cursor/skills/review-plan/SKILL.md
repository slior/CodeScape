---
name: review-plan
description: >-
  Reviews an implementation plan file for correctness, completeness, and
  consistency against the actual codebase. Checks that code and architecture
  assumptions hold, that design and implementation are consistent, that test
  coverage is complete, that a cleanup step and full test-suite run are
  included, and that any architectural changes are justified. Runs
  `adr-fitness plan` on every plan and folds that report into the same
  severity-sorted issue list. Writes that list to the given output file.
  Use when asked to review a plan, audit an implementation plan, check a plan
  for issues, or when the user provides a plan file path and an output path.
---

# Review plan

Audit a written implementation plan against the real codebase and write a
severity-sorted issue list to a file.

## Required inputs

Both are **mandatory**. If either is missing, ask before proceeding.

| Input | Description |
|-------|-------------|
| **Plan file path** | Path to the plan to review (e.g. `docs/superpowers/plans/2026-06-11-my-feature.md`) |
| **Output file path** | Where to write the findings (e.g. `tmp/reviews/review1.md`) |

## Quick checklist

Copy and track:

```
Review plan
- [ ] Step 1: Read the plan end-to-end
- [ ] Step 2: Read every source file the plan references
- [ ] Step 3: Run checks A–I
- [ ] Step 4: Write severity-sorted output
```

---

## Step 1 — Read the plan

Read the full plan file. While reading, note:

- Which source files the plan says it will create or modify
- Which symbols (types, constants, functions, exports) the plan claims exist or will be added
- The proposed function/method signatures and their parameter types
- Which test cases the coverage matrix (or equivalent section) lists as required
- What the visual design or expected output looks like (if shown)

---

## Step 2 — Read the real code

Read every source file mentioned in the plan — **including test files**. Also read:

- The module's `index.ts` (or equivalent) to check what is actually exported
- Any `tsconfig.json` / compiler config to check strictness flags
- Existing test files for the modules being changed

Read files before drawing conclusions. Do not rely on the plan's description of what the code currently does.

---

## Step 3 — Run all checks

Work through each check below in order. Collect every issue as you go. Check I runs for every plan, including one whose prose changes no structure and one that should say `changes: none`.

### Check A — Architecture assumptions

For each specific claim the plan makes about existing code, verify it against the actual file.

Look for:
- **Line-number references** — do those lines actually contain what the plan says?
- **Claimed exports** — is the symbol actually exported from the module/package index?
- **Claimed function signatures** — does the real signature match what the plan says it does?
- **Claimed constants** — does the constant exist at the expected path with the expected value?

Example of a bad assumption: the plan says `import { FOO } from "@my-package/core"` but `FOO` is only in `src/types.ts` and not re-exported from `src/index.ts`.

### Check B — Type-system correctness

Read the plan's proposed TypeScript code with the project's compiler flags in mind (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes).

Look for:
- **`readonly` / mutability mismatch** — the plan uses `as const` in a test but the function parameter is `T[]` (mutable). TypeScript strict mode rejects assigning `readonly T[]` to `T[]`. Fix: use `ReadonlyArray<T>`.
- **Optional properties** — `exactOptionalPropertyTypes: true` means `{ x?: string }` and `{ x: string | undefined }` are not the same.
- **`noUncheckedIndexedAccess`** — array access like `arr[0]` returns `T | undefined`, not `T`.

These will cause `typecheck` to fail even if the runtime tests pass.

### Check C — Existing tests that will break

The plan changes code. Some existing tests likely assert the **old format or behaviour**. Read existing test files for the modules being changed and check whether any assertions will fail after the planned change.

Common patterns that break:
- A test asserts an exact output string (e.g. `assert.match(out, /tool=write-file-text/)`) but the change rewrites that output into a table where `tool` and `write-file-text` are separate columns — the literal `tool=write-file-text` will no longer appear.
- A test asserts a format (`" — "` separator) that the plan removes.
- A test imports a symbol the plan renames or deletes.

For each broken test, check whether the plan says to update or remove it. If not, flag it.

### Check D — Import placement and duplicate imports

Scan the plan's code snippets for import statements.

Look for:
- **Import inside a function body** — an `import` declaration appearing inside a function/method block is a syntax error in ESM. The plan should explicitly say to add the import at the top of the file.
- **Duplicate imports** — a task says to add `import { A, B }` to a test file that already imports `{ A }`. Duplicate imports are invalid ESM. The plan should say to **update** the existing import line.

### Check E — Coverage matrix vs actual test code

If the plan contains a coverage matrix or "Test coverage" table that lists required test cases, compare every row in that table against the test code written in the tasks.

For each row in the matrix that has no corresponding test in any task's code block, flag it as a gap. Coverage rows marked "required" with no test code mean the plan's own quality bar is not met.

### Check F — Design consistency

Compare the plan's **visual design** or described output format against the **implementation code**.

Example: the design shows multiline value preview lines appearing immediately under each row in a table. The implementation code batches all preview lines after the entire table. The output will look different from the spec.

If the implementation does not produce what the design describes, flag it.

### Check G — Orphan exports and missing implementations

Look at the plan's "File structure" or "New files" section. For each export or symbol listed there, verify it is actually implemented in some task's code block and tested.

Common gap: the file structure says a module exports `formatFoo`, `formatBar`, and `formatSection`, but only `formatFoo` and `formatBar` appear in any task code. `formatSection` is never implemented, never tested, never called — but an implementing agent will try to write it.

### Check H — Dead code and cleanup

After the plan's changes, some symbols will no longer be used. Check:

- Are any existing constants, functions, or imports **removed from use** by the planned changes but never explicitly deleted?  
  Example: a constant `SEPARATOR = " — "` is used only in the function the plan rewrites. The plan does not say to remove `SEPARATOR`, so it becomes dead code.
- Does the plan include a **dedicated code cleanup step** (a task or step explicitly for removing dead code, checking for orphan exports, naming consistency)?
- Does the plan run **the full monorepo test suite** (not just the package under development) at least once, to catch cross-package regressions?  
  Example: `cd packages/cli && npm test` runs only CLI tests. `npm test` from the repo root also runs `packages/core` tests. If the plan never runs the latter, cross-package breaks go undetected.

### Check I — adr-fitness declared changes

Run this check on every plan. Do not skip it because the prose looks non-structural, and do not skip it when the plan should say `changes: none`.

From the repository root, if `tools/adr-fitness/dist/bin.js` is missing, build it first with `npx nx build adr-fitness`. That build does not depend on whether the prose looks structural. If the build fails, record one HIGH issue that quotes the build output. Do not run the plan command, do not invent a JSON report, and do not run the advisory prompt.

When `tools/adr-fitness/dist/bin.js` is present, run this from the repository root. `<planPath>` is the plan file path. Capture the exit code, stdout, and stderr.

```bash
node tools/adr-fitness/dist/bin.js plan <planPath>
```

On exit 0 or 1 the command prints a JSON report. On exit 2 it prints a plain-text line and no JSON. `runPlan` returns JSON only for exit 0 and 1. Exit 2 text is a single plain-text line: `invalid adr-fitness.config.json` (or `cannot read adr-fitness.config.json`) from `loadConfig`, `cannot read …` from a missing plan or from `loadProject` (adr dir, ADR markdown, or sidecar), or `buildModel`'s error.

Do not call `loadLlmPromptTemplate`. It is not a CLI. It only `readFileSync`s the prompt next to its own module.

The JSON report is an input to the Step 4 write-up. Do not emit the JSON as the review, and do not add an appendix. Exit 0 is not itself "No issues found": checks A–H can still find issues, and the advisory pass can still add MEDIUM issues.

#### When stdout is the JSON report (exit 0 or 1)

This mapping applies only on this path.

These become numbered HIGH issues. Quote the message. On a meta failure also quote `rule`. On a claim also quote `id`.

- Every string in `blockErrors`
- Every string in `entryErrors`
- Every entry in `metaFailures`
- Every claim with `status: "violation"`

A missing fence is a HIGH `blockErrors` issue for every plan, not only a structural one. `runPlan` puts `missing adr-fitness declared-changes block` in `blockErrors` and returns exit 1 for any markdown that has no fence. A valid `changes: none` block is not a `blockErrors` issue.

Claims with `status: "pass"` are not issues.

A claim with `status: "not-covered"` is not an issue by itself. Those claims go through the advisory prompt below.

Read the advisory prompt from `tools/adr-fitness/dist/llm-prompt.md` after the build (postbuild copies it) or from `tools/adr-fitness/src/llm-prompt.md`. Follow that file only when stdout is the JSON report. Its inputs are:

1. The plan markdown.
2. The JSON report.
3. For each `not-covered` claim: its id, its statement, and the ADR Decision section.

Take each statement from the claim with that id in the ADR sidecar. Sidecars are the `NNN-slug.fitness.yaml` files beside ADR markdown under `adrDir` (`docs/adrs` unless `adr-fitness.config.json` sets `adrDir`), the markdown name with `.md` replaced by `.fitness.yaml`. The ADR number is the claim id's prefix before the first `.` (`001.1` is ADR `001`); it equals that sidecar's `adr` field. Take the Decision section from that ADR's markdown: the body under the heading named by `decisionHeading` in `adr-fitness.config.json`, or `Decision` when that field is absent. Do not invent a statement or a decision that was not given.

Follow the prompt's own output rules. Each `conflict` verdict and each omitted structural change becomes a numbered MEDIUM issue. `consistent` and `not-applicable` are not issues. This pass is advisory and does not change the engine's exit code. Run it even when the `not-covered` list is empty, so an omitted structural change is still reported. A valid `changes: none` block does not skip this pass.

#### When the command exits 2, or stdout is not JSON

Do not `JSON.parse` stdout. Write one numbered HIGH issue that quotes that text. When stdout is empty and the text is on stderr (the CLI usage line when the plan path is missing), quote the stderr line the same way. Skip the advisory prompt on this path. There is no JSON report and no `not-covered` list. The review file is still the severity sections from Step 4.

---

## Step 4 — Write the output

Create parent directories for the output file if needed, then write a markdown file.

### Output format

```markdown
# Plan Review: <plan filename>
**Plan file:** `<plan file path>`

Issues are listed from highest to lowest severity.

---

## HIGH

- **[H1] <Short title>**
  <Concrete explanation. Quote the plan and the real code. Say exactly what will go wrong.>

## MEDIUM

- **[M1] <Short title>**
  <Concrete explanation.>

## LOW

- **[L1] <Short title>**
  <Concrete explanation.>
```

### Severity guide

| Severity | When to use |
|----------|-------------|
| **HIGH** | Will cause a syntax error, typecheck failure, or test suite to be broken after the task is applied as written |
| **MEDIUM** | Produces wrong output, missing required test coverage, inconsistency between design and implementation, missing implementations, no cleanup pass |
| **LOW** | Latent correctness bug, misleading instructions that could confuse an agent, redundant or incorrect test-management advice, incomplete monorepo test run |

Check I does not use this table. `blockErrors`, `entryErrors`, `metaFailures`, claims with `status: "violation"`, a failed build, and a non-JSON command result are HIGH. Advisory `conflict` verdicts and omitted structural changes are MEDIUM.

If a severity has no issues, omit that section. Check I issues use these same sections and the same `[H1]` / `[M1]` / `[L1]` numbering. Do not paste the adr-fitness JSON report into the file, and do not add an appendix in place of these sections.

When checks A–H, the engine report, and the advisory pass produce no issues, the file is the single line `No issues found` and nothing else.

---

## Example invocation

**User:** "Review the plan in `docs/superpowers/plans/my-feature.md` and write findings to `tmp/reviews/review1.md`."

**Agent:** Read skill → read plan → read referenced source files → run checks A–I → write `tmp/reviews/review1.md` → confirm. The file is the single line `No issues found`, or `HIGH` / `MEDIUM` / `LOW` sections with numbered issues.
