# adr-fitness

adr-fitness reads a project's architecture decision records and the YAML sidecar next to each one, then reports whether those sidecars still match the decisions. It does not import sw3d. This build checks sidecar shape, claim ids, decision hashes, and supersession links. It does not run automated claim checks yet. A sidecar with an `automated` claim makes `check` exit 2.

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
node tools/adr-fitness/dist/bin.js --help
node tools/adr-fitness/dist/bin.js -h
```

`--help` prints `Usage: adr-fitness <check|rehash> [args]`. That line names the program. It is not a shell command.

`[root]` is the project directory. It defaults to the current working directory. Configuration is `adr-fitness.config.json` in that directory. See [Configuration](#configuration).

No arguments prints usage to stderr and exits 2. `--help` and `-h` print the same line and exit 0. An unknown command prints `unknown command: <name>` and exits 2.

### check

Reads the ADRs and their `*.fitness.yaml` sidecars, runs the meta-checks, and prints a report on stdout.

```bash
node tools/adr-fitness/dist/bin.js check tools/adr-fitness/fixtures/ok-manual
```

```
001.1 none Not automated yet.
summary: pass=0 violation=0 spec=0 llm=0 manual=0 none=1 superseded=0
```

A failing run prints one line per meta-check failure, then one line per claim, then the same summary. A stale decision hash looks like this:

```
4 docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash
```

| Exit | Meaning |
| --- | --- |
| 0 | Meta-checks passed. |
| 1 | One or more meta-checks failed. |
| 2 | The project could not be read, or a sidecar has an `automated` claim. |

### rehash

Rewrites `decisionHash` in each sidecar whose ADR has a `Decision` section. It edits those files in place and prints nothing when it succeeds.

```bash
node tools/adr-fitness/dist/bin.js rehash path/to/project
```

| Exit | Meaning |
| --- | --- |
| 0 | Hashes were written. |
| 1 | An ADR has no section to hash. Stdout names that file. |
| 2 | The project could not be read. |

## Configuration

`adr-fitness.config.json` is optional. It lives in the project root you pass to the CLI. If the file is missing, every field uses the default below. Invalid JSON, or an `adrPattern` that is not a valid regular expression, makes the command exit 2. Fields not listed here are ignored.

`adrDir` and `checksDir` are relative to that root unless the value is an absolute path. If you set `adrDir` and omit `checksDir`, `checksDir` becomes `<adrDir>/checks`.

`check` and `rehash` use `adrDir`, `adrPattern`, and `decisionHeading`. The other fields are read and stored. This build does not scan source files or run check functions.

| Field | Default | Meaning |
| --- | --- | --- |
| `adrDir` | `docs/adrs` | Directory of the ADR markdown files and their sidecars. |
| `adrPattern` | `^(\\d+)-.+\\.md$` | Regular expression matched against a file name in `adrDir`. The first capture group is the ADR number. `index.md` does not match, so it is ignored. |
| `decisionHeading` | `Decision` | Heading of the section that is hashed. A MADR project sets this to `Decision Outcome`. |
| `checksDir` | `<adrDir>/checks` | Directory for check files. Not used by this build. |
| `sources` | `["**/*.ts", "**/*.tsx"]` | Globs of source files for a later repo model. Not used by this build. |
| `configFiles` | `["**/package.json", "**/tsconfig*.json"]` | Globs of JSON config files for that model. Not used by this build. |
| `testGlobs` | `["**/*.spec.ts", "**/*.test.ts"]` | Globs of test files scanned for claim tags. Not used by this build. |
| `checkTimeoutMs` | `5000` | Milliseconds one check function may run. Not used by this build. |
| `testFunctions` | `["it", "test"]` | Function names whose first string argument is a test title. Not used by this build. |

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
| `checksHash` | no | Same shape as `decisionHash`. `rehash` leaves it unchanged. |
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

A sidecar that contains an `automated` claim is valid YAML. `check` still exits 2 when any claim in the project has that status.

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
