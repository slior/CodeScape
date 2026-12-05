# adr-fitness

adr-fitness reads a project's architecture decision records and the YAML sidecar next to each one, then reports whether the sidecars still match the decisions and whether the code still honors them. It does not import sw3d. `check` runs meta-checks on the sidecars, builds a model of the project's TypeScript sources and JSON configs, and runs each claim's check function against that model. `plan` runs the same check functions against a design plan's declared changes before the plan is implemented. `rehash` rewrites the hashes a sidecar stores.

Run the commands below from the repository root. The project is not an npm workspace, so the binary is the built file, not `npx adr-fitness`.

## Build, test, and run

Install dependencies once, from the repository root. Node.js 18 or newer.

```bash
npm install
npx nx build adr-fitness
```

`build` compiles TypeScript into `tools/adr-fitness/dist` and adds a `#!/usr/bin/env node` line to `dist/bin.js`.

```bash
npx nx test adr-fitness
npx nx test adr-fitness -- --testPathPattern=cli
npx nx typecheck adr-fitness
npx nx lint adr-fitness
```

Jest arguments go after `--`.

Build before you run the CLI:

```bash
node tools/adr-fitness/dist/bin.js check tools/adr-fitness/fixtures/ok-manual
```

## Commands

After `npx nx build adr-fitness`, run the built file with `node`. There is no `adr-fitness` command on your PATH.

```bash
node tools/adr-fitness/dist/bin.js <check|rehash> [root]
node tools/adr-fitness/dist/bin.js plan <plan.md> [root]
node tools/adr-fitness/dist/bin.js --help
node tools/adr-fitness/dist/bin.js -h
```

`--help` prints `Usage: adr-fitness <check|rehash|plan> [args]`. That line names the program. It is not a shell command.

`[root]` is the project directory. It defaults to the current working directory. Configuration is `adr-fitness.config.json` in that directory. See [Configuration](#configuration).

No arguments prints usage to stderr and exits 2. `--help` and `-h` print the same line and exit 0. An unknown command prints `unknown command: <name>` and exits 2. `plan` with no plan path prints `Usage: adr-fitness plan <plan.md> [root]` and exits 2.

### check

Reads the ADRs and their `*.fitness.yaml` sidecars, runs the meta-checks, builds the repo model, runs the check function of every `automated` claim that names one, and prints a report on stdout.

```bash
node tools/adr-fitness/dist/bin.js check tools/adr-fitness/fixtures/checks-violation
```

```
001.1 violation src/a.ts:1 src/a.ts imports node:fs
summary: pass=0 violation=1 spec=0 llm=0 manual=0 none=0 superseded=0
```

The report has one line per meta-check failure, then one line per claim in id order, then a summary that counts every claim by outcome. A claim line is one of:

| Line | Meaning |
| --- | --- |
| `<id> pass` | The claim's check function returned no violations. |
| `<id> violation [file[:line]] <message>` | The check returned violations, threw, timed out, or inspected nothing. Several violation messages are joined with `; `. |
| `<id> spec` | The claim is proven by a tagged test. `check` confirms the tag exists but does not run the test. |
| `<id> llm\|manual\|none <reason>` | The claim is not evaluated. The reason comes from the sidecar. |
| `<id> superseded <adr>` | The claim was replaced by the named ADR. |

A meta-check failure line starts with the rule number. A stale decision hash looks like this:

```
4 docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash
```

When any meta-check fails, check functions do not run, and each `automated` check-function claim is reported as `none not evaluated: meta-check failure`.

| Exit | Meaning |
| --- | --- |
| 0 | Meta-checks passed and no claim is a violation. Unevaluated claims (`spec`, `llm`, `manual`, `none`, `superseded`) do not change the exit code. |
| 1 | A meta-check failed, or a claim is a violation. |
| 2 | The config or project could not be read, or a source file could not be parsed into the model. |

### Meta-checks

| Rule | Checks |
| --- | --- |
| 1 | Every ADR has a sidecar, and every sidecar has an ADR. |
| 2 | Every sidecar parses and matches the schema in [Sidecar](#sidecar). |
| 3 | Claim ids are `<adr>.<n>` and unique. |
| 4 | The ADR has a decision section, and `decisionHash` matches it. |
| 5 | An ADR with a check file has a `checksHash`, an ADR without one has none, the check file's imports resolve, and the hash is current. |
| 6 | Each `check:` name is a function exported by the ADR's check file, and every exported function is named by a claim. |
| 7 | Each `spec: true` claim has at least one test whose title contains `[<id>]`, and every tag names an existing claim. |
| 8 | `supersededBy` names an existing ADR, and supersession links form no cycle. |

### plan

Reads one `adr-fitness` declared-changes block from a design plan, applies it to the repo model as an overlay, runs the check functions against the overlay, and prints a JSON report on stdout. The plan path is relative to the current directory. `[root]` defaults to the current directory.

```bash
node tools/adr-fitness/dist/bin.js plan tools/adr-fitness/fixtures/plan-add-import/plan.md tools/adr-fitness/fixtures/plan-add-import
```

```json
{
  "planPath": "plan.md",
  "blockFound": true,
  "blockErrors": [],
  "entryErrors": [],
  "metaFailures": [],
  "claims": [
    {
      "id": "001.1",
      "status": "violation",
      "message": "src/added.ts imports node:fs",
      "file": "src/added.ts",
      "line": 3
    }
  ],
  "counts": {
    "pass": 0,
    "violation": 1,
    "notCovered": 0,
    "notCoveredBy": { "spec": 0, "llm": 0, "manual": 0, "none": 0, "superseded": 0, "notEvaluated": 0 }
  }
}
```

The real output puts every `notCoveredBy` field on its own line. A claim's `status` is `pass`, `violation`, or `not-covered`. A `not-covered` claim has a `reason`: `spec`, `llm`, `manual`, `none`, `superseded`, or `not-evaluated`. Spec-backed claims are always `not-covered` here, because tests prove them only on real code. Meta-check failures and block errors leave check-function claims `not-evaluated`. For a new fact, `file` is the plan path and `line` is the line of the block's opening fence.

| Exit | Meaning |
| --- | --- |
| 0 | The block is valid, every entry applies, meta-checks pass, and no claim is a violation. |
| 1 | A meta-check failed, the block is missing, duplicated, or malformed, an entry could not be applied, or a claim is a violation. |
| 2 | The config, project, or plan file could not be read, or a source file could not be parsed into the model. |

`src/llm-prompt.md` (copied to `dist/llm-prompt.md`) is a prompt for an optional LLM review of the plan against the claims the engine did not cover. Its inputs are the plan, this JSON report, and the ADRs. The engine never calls an LLM, and the review does not change the exit code.

#### Declared changes

A plan holds exactly one fenced block with the info string `adr-fitness`. A plan that changes no structure says so:

````markdown
```adr-fitness
changes: none
```
````

Otherwise the block lists the edits the plan will make. This one adds a module that imports `fs`:

````markdown
```adr-fitness
addModules:
  - path: src/added.ts
addImports:
  - from: src/added.ts
    specifier: fs
setTopLevelStatements:
  - module: src/added.ts
    kinds: [import]
```
````

| List | Fields |
| --- | --- |
| `addPackages` | `name`, `directory` |
| `removePackages` | `name` |
| `addModules` | `path`, optional `package` |
| `removeModules` | `path` |
| `addImports`, `removeImports` | `from`, `specifier` (as written), optional `kind` (default `static`), optional `typeOnly` |
| `addPackageDependencies` | `package`, `dependency`, `version`, optional `type` (`dependencies` by default, `devDependencies`, or `peerDependencies`) |
| `removePackageDependencies` | `package`, `dependency`, optional `type` (every section when omitted) |
| `setConfig` | `file`, `path` (JSON Pointer), `value` |
| `removeConfig` | `file`, `path` (JSON Pointer) |
| `addCalls`, `removeCalls` | `module`, `callee` |
| `addExports` | `module`, `name`, optional `from` (specifier, for a re-export) |
| `removeExports` | `module`, `name` |
| `setTopLevelStatements` | `module`, `kinds` (the module's full, ordered list of statement kinds) |

All removals apply first, then additions. A removal must match at least one fact in the current model, and it removes every fact it matches. The overlay must be a model that real code could produce, so these are entry errors:

- An added module with no `setTopLevelStatements` entry.
- A static import or re-export added to, or removed from, a module whose `setTopLevelStatements` is not updated to match.
- Removing a module or package that is still referenced.
- A sourced export with no matching re-export import.
- Two additions that write the same config pointer, or one pointer and its prefix.

Import targets, package membership, and tsconfig options are recomputed on the overlay the same way the model builder computes them. The full rules are in [the design doc](docs/adr-fitness-design.md).

### rehash

For each sidecar paired with an ADR, rewrites `decisionHash` from the ADR's decision section and `checksHash` from the ADR's check file. It edits those files in place and prints nothing when it succeeds. Run it after you edit a decision section or any file in `checksDir`, and commit the sidecar change with that edit.

```bash
node tools/adr-fitness/dist/bin.js rehash path/to/project
```

`checksHash` covers `<checksDir>/<adr>.ts`, every file it imports inside `checksDir`, and the engine's shipped API contract (`api-contract.json`). When an ADR has no check file, `rehash` removes `checksHash` from its sidecar.

| Exit | Meaning |
| --- | --- |
| 0 | Hashes were written. |
| 1 | An ADR has no section to hash, or its check file's imports could not be resolved. Stdout names the problem. Sidecars processed before it are already rewritten. |
| 2 | The project could not be read. |

## Check functions

A check file is `<checksDir>/<adr>.ts`, for example `docs/adrs/checks/001.ts`. Each `automated` claim with `check: <name>` runs the function the file exports under that name. A check file may import other files inside `checksDir`, and types from `"adr-fitness"`:

```ts
import type { Query, Violation } from "adr-fitness";

export function noFs(query: Query): readonly Violation[] {
  const modules = query.modules("src/**");
  const violations: Violation[] = [];
  for (const entry of query.importsFrom(modules)) {
    if (entry.target.kind === "external" && entry.target.name === "node:fs") {
      violations.push({ message: `${entry.from} imports node:fs`, file: entry.from, line: entry.at.line });
    }
  }
  return violations;
}
```

An empty list passes. The engine transpiles the file in memory and runs each claim in its own `node:vm` context, with no filesystem, environment, network, or clock. That context stops accidental access. It is not a security sandbox.

`Query` exposes `modules`, `packages`, `configs`, `configValue`, `importsFrom`, `importersOf`, `callsIn`, `exportsOf`, and `statementsOf`. The types are in `src/adr-fitness.d.ts`. A selector (`modules`, `packages`, `configs`, `configValue`) that matches nothing fails the claim, unless the call passes `{ allowEmpty: true }`. A check that never gets a non-empty result from a selector fails with `inspected nothing`. So does a check that throws, returns a promise, or runs longer than `checkTimeoutMs`.

## Spec-backed claims

An `automated` claim with `spec: true` is proven by the project's own tests. Put `[<claim id>]` in the title of at least one test case, for example `it("[007.1] writes the byte length of each component", ...)`. Only calls to the functions in `testFunctions` count, so a tag on `describe` does not. `check` verifies that a tag exists (meta-check 7). The project's test runner proves the claim.

## Configuration

`adr-fitness.config.json` is optional. It lives in the project root you pass to the CLI. If the file is missing, every field uses the default below. Invalid JSON, or an `adrPattern` that is not a valid regular expression, makes the command exit 2. Fields not listed here are ignored.

`adrDir` and `checksDir` are relative to that root unless the value is an absolute path. If you set `adrDir` and omit `checksDir`, `checksDir` becomes `<adrDir>/checks`.

Every field is used by `check` and `plan`. `rehash` uses `adrDir`, `adrPattern`, `decisionHeading`, and `checksDir`.

`.gitignore` rules and every `node_modules` directory are always excluded from `sources`, `configFiles`, and `testGlobs`. Files under `checksDir` and files that match `testGlobs` never become modules in the model.

| Field | Default | Meaning |
| --- | --- | --- |
| `adrDir` | `docs/adrs` | Directory of the ADR markdown files and their sidecars. |
| `adrPattern` | `^(\\d+)-.+\\.md$` | Regular expression matched against a file name in `adrDir`. The first capture group is the ADR number. `index.md` does not match, so it is ignored. |
| `decisionHeading` | `Decision` | Heading of the section that is hashed. A MADR project sets this to `Decision Outcome`. |
| `checksDir` | `<adrDir>/checks` | Directory of check files, one per ADR, named `<adr>.ts`. |
| `sources` | `["**/*.ts", "**/*.tsx"]` | Globs of source files that become modules in the repo model. |
| `configFiles` | `["**/package.json", "**/tsconfig*.json"]` | Globs of JSON files whose parsed content enters the model. `package.json` files also define its packages. |
| `testGlobs` | `["**/*.spec.ts", "**/*.test.ts"]` | Globs of test files scanned for claim tags. |
| `checkTimeoutMs` | `5000` | Milliseconds one check function may run before its claim fails with a timeout. |
| `testFunctions` | `["it", "test"]` | Function names whose first string argument is a test title. |

```json
{
  "adrDir": "docs/adrs",
  "decisionHeading": "Decision"
}
```

## Sidecar

Each ADR `name.md` in `adrDir` has a sidecar `name.fitness.yaml` in the same directory. For `docs/adrs/001-example.md` the sidecar is `docs/adrs/001-example.fitness.yaml`.

The parser rejects unknown fields, empty strings, and an empty `claims` array. A field that fails these rules is reported as meta-check 2.

| Field | Required | Meaning |
| --- | --- | --- |
| `adr` | yes | ADR number. It must equal the number captured from the sidecar's file name. |
| `decisionHash` | yes | `sha256:` and 64 lowercase hex digits. Hash of the section named by `decisionHeading`. `rehash` rewrites it. |
| `checksHash` | when the ADR has a check file | Same shape as `decisionHash`. Hash of the ADR's check file, the files it imports, and the API contract. `rehash` rewrites it. |
| `claims` | yes | One or more claim objects. |

Each claim:

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Non-empty string. `check` requires `<adr>.<n>` and a unique id, for example `001.1`. |
| `statement` | yes | Non-empty string. |
| `kind` | yes | `structure`, `config`, `output`, `cli`, or `judgment`. Descriptive only. |
| `status` | yes | `automated`, `llm`, `manual`, `none`, or `superseded`. |
| `reason` | for `llm`, `manual`, `none` | Non-empty string. |
| `check` | for `automated`, instead of `spec` | Non-empty string. Name of a check function. |
| `spec` | for `automated`, instead of `check` | Must be `true`. |
| `supersededBy` | for `superseded` | Non-empty string. The successor ADR number. |

`automated` has exactly one of `check` or `spec`. `check` and `spec` are rejected on `llm`, `manual`, `none`, and `superseded`.

`check` runs the function named by `check`, and verifies the test tag for `spec: true` (see [Spec-backed claims](#spec-backed-claims)). Claims with any other status are reported with their reason and never change the exit code.

```yaml
adr: "001"
decisionHash: "sha256:9d3fdd8ff98c1dd0e1e5545415cd26eb34d66bda97ffced5879776c95af94f6f"
claims:
  - id: "001.1"
    statement: "The engine is portable."
    kind: structure
    status: none
    reason: "Not automated yet."
```
