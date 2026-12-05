# Adr-fitness

`adr-fitness` reads a project's architecture decision records and the YAML sidecar next to each one.

It builds a model of the TypeScript sources and JSON configs, and then reports whether the claims in those sidecars hold.

## Operation

Build the CLI from the repository root before running it.

```bash
npx nx build adr-fitness
```

The build compiles `src/` with `tsc`, then runs `scripts/postbuild.mjs`. That script prepends `#!/usr/bin/env node` to `dist/bin.js` and copies `src/api-contract.json` into `dist/`.

Run the built file with Node. The optional `root` is the project directory and defaults to the current working directory. The tool reads `adr-fitness.config.json` from that directory. A missing file uses the defaults in `loadConfig`.

```bash
node tools/adr-fitness/dist/bin.js check [root]
node tools/adr-fitness/dist/bin.js rehash [root]
node tools/adr-fitness/dist/bin.js --help
```

`check` reads the ADRs and their sidecars, runs the meta-checks, builds the repository model, evaluates the claims, and prints a report on stdout.

| Exit | Meaning |
| --- | --- |
| 0 | The meta-checks passed and no claim is a violation. |
| 1 | A meta-check failed, or a claim is a violation. |
| 2 | The config, the ADR directory, or the repository model could not be read. |

`rehash` rewrites `decisionHash` on each sidecar that belongs to an ADR. When that ADR has a check file, it also rewrites `checksHash`. A successful run prints nothing.

| Exit Code | Meaning |
| --- | --- |
| 0 | The hashes were written. |
| 1 | An ADR has no decision section to hash, or a check file's import closure failed. |
| 2 | The config or the ADR directory could not be read. |

`--help` and `-h` print `Usage: adr-fitness <check|rehash> [args]` to stderr and exit 0.  
No arguments print the same line and exit 2.  
An unknown command prints `unknown command: <name>` to stderr and exits 2.

`check` and `rehash` write their text, including their own errors, to stdout. If `main` throws, `src/bin.ts` prints the message to stderr and exits 1.

| Command | Description | Notes |
| --- | --- | --- |
| `npx nx typecheck adr-fitness` | Typechecks `src`, including the spec files. | Uses `tsconfig.spec.json` and does not emit JavaScript. |
| `npx nx lint adr-fitness` | Lints the package directory. | Uses ESLint. |
| `npx nx test adr-fitness` | Runs the unit tests with Jest. | The Jest config drops the `@sw3d/model` mapper and ignores `fixtures/`. |

## Main Modules

The tool is split by responsibility. `types.ts` holds the shared records (`ProjectConfig`, `Sidecar`, `Claim`, `Report`). `paths.ts` orders paths and makes them relative. Both are used across the modules below.

### CLI

Starts the process, chooses a command, and turns that command's result into stdout, stderr, and an exit code.

The entry point is `src/bin.ts`. It calls `main` in `src/cli.ts` with the arguments after the script path.

Node calls `main`. `main` calls `runCheck(root)` or `runRehash(root)`, writes the returned text to stdout, and returns the code to `bin.ts`.

### Project loader

Reads the project configuration, the ADR markdown, and the `*.fitness.yaml` sidecars.

The entry points are `loadConfig` in `src/config.ts` and `loadProject` in `src/load.ts`. `loadProject` calls `parseSidecar` in `src/sidecar.ts` for each sidecar file.

Check and Rehash each call `loadConfig`, then `loadProject`. `loadConfig` returns a `ProjectConfig`. `loadProject` returns a `LoadResult`: the ADRs, the valid sidecars, every sidecar path that was present, parse failures, and a read error when the ADR directory cannot be read.

### Check

Runs the `check` command and formats its report.

The entry point is `runCheck` in `src/check-cmd.ts`. It returns `{ code, text }`. The text comes from `formatReport` in `src/report.ts`.

The CLI calls `runCheck`. Inside the command, `claimOutcome` turns each claim into a `ClaimOutcome` and calls the check runtime for an automated claim that names a check function.

### Rehash

Rewrites sidecar hashes in place.

The entry point is `runRehash` in `src/rehash.ts`. It returns `{ code, text }` and is synchronous.

The CLI calls `runRehash`. For each sidecar paired with an ADR of the same number, it writes a new YAML document at the sidecar path.

### Meta-checks

Checks that the ADR records are internally consistent before any claim function runs.

The entry point is `runMetaChecks` in `src/meta.ts`. It returns `MetaFailure` values for pairing, claim ids, decision hashes, check hashes, exported check functions, spec tags, and supersession links.

Check calls `runMetaChecks` after a successful load and concatenates `LoadResult.loadErrors` (sidecar parse failures) onto that list. Tag collection for spec claims is `collectClaimTags` in `src/tags.ts`, called from `runMetaChecks`.

### Check runtime

Loads a check file, finds its import closure, and runs one exported function inside a `vm` context.

The entry points are `runClaimCheck` in `src/check-run.ts`, `resolveCheckClosure` in `src/check-resolve.ts`, and `loadExport`, `listFunctionExports`, and `callCheck` in `src/check-load.ts`.

Check calls `runClaimCheck` with the project config, the repository model, the ADR number, and the export name. Meta-checks and Rehash call `resolveCheckClosure`. Meta-checks also call `listFunctionExports` to compare the file's function exports with the claim names.

### Repository model

Builds a frozen model of the project's TypeScript sources, packages, and JSON configs, and answers questions about that model.

The entry points are `buildModel` in `src/build-model.ts` and `createQuery` in `src/query.ts`.

Check calls `buildModel`. The check runtime calls `createQuery` and passes the resulting `Query` into the check function.

### Hashing

Hashes a decision section, and hashes a check file together with the shipped API contract.

The entry points are `extractDecisionSection` and `decisionHash` in `src/decision.ts`, and `computeChecksHash` in `src/checks-hash.ts`. Both hash functions prefix the digest with `sha256:`.

Meta-checks call them to compare the hashes stored in a sidecar. Rehash calls them to compute the values it writes. The `checksHash` and the API contract flow describes when each value is computed and what a mismatch means.

### Check API

The type contract a check file compiles against.

The package entry is `src/api.ts`, which re-exports types only. Check authors compile against the ambient module in `src/adr-fitness.d.ts`. `src/check-api.ts` defines `Check` and `Violation`.

A check file imports `Query`, `Check`, and `Violation` from `"adr-fitness"`. The check runtime calls the exported function with that shape: `(query: Query) => readonly Violation[]`. A runtime `require("adr-fitness")` receives a frozen empty object from `src/check-load.ts`.

## Module Dependencies

Arrows point from the module that calls to the module it calls.

```mermaid
flowchart TB
  cli["CLI"]
  check["Check"]
  rehash["Rehash"]
  loader["Project loader"]
  meta["Meta-checks"]
  runtime["Check runtime"]
  model["Repository model"]
  hashing["Hashing"]
  api["Check API"]

  cli -->|"runCheck"| check
  cli -->|"runRehash"| rehash
  check -->|"loadConfig, loadProject"| loader
  check -->|"runMetaChecks"| meta
  check -->|"buildModel"| model
  check -->|"runClaimCheck"| runtime
  rehash -->|"loadConfig, loadProject"| loader
  rehash -->|"decisionHash, computeChecksHash"| hashing
  rehash -->|"resolveCheckClosure"| runtime
  meta -->|"decisionHash, computeChecksHash"| hashing
  meta -->|"resolveCheckClosure, listFunctionExports"| runtime
  runtime -->|"createQuery"| model
  runtime -->|"Check and Violation"| api
  api -->|"Query and model types"| model
```

**CLI** depends on Check and Rehash. It dispatches the two commands and returns their exit codes.

**Check** depends on the project loader to read the config, the ADRs, and the sidecars. It depends on meta-checks for the structural failures. It depends on the repository model for the `RepoModel` the claims inspect. It depends on the check runtime to evaluate an automated claim.

**Rehash** depends on the project loader for the same read. It depends on hashing for the new `decisionHash` and `checksHash`. It depends on the check runtime for the import closure that `computeChecksHash` covers.

**Meta-checks** depend on hashing to decide whether `decisionHash` and `checksHash` are current. They depend on the check runtime to resolve each check file and to list its function exports.

**Check runtime** depends on the repository model to build the `Query` handed to the check function. It depends on the Check API for the `Check` and `Violation` shapes that function returns.

**Check API** depends on the repository model. `Query` and the model records (`Module`, `Package`, `Config`, `Import`, `Call`, `Export`) are defined there and re-exported.

The project loader, hashing, and the repository model do not call the other modules in this diagram.

## External dependencies

```mermaid
flowchart LR
  nodeHost["Node"]
  checkModules["Check modules"]
  pkg["adr-fitness"]
  typescript[/typescript/]
  yaml[/yaml/]
  picomatch[/picomatch/]
  fastGlob[/fast-glob/]
  ignoreLib[/ignore/]
  jest[/jest/]
  typesNode[/"@types/node"/]
  typesPicomatch[/"@types/picomatch"/]
  configFile["adr-fitness.config.json"]
  sidecars["*.fitness.yaml"]
  contract["api-contract.json"]

  nodeHost -->|"runs dist/bin.js"| pkg
  checkModules -->|"imports types from adr-fitness"| pkg
  pkg -->|"parses and transpiles TypeScript"| typescript
  pkg -->|"parses and writes sidecars"| yaml
  pkg -->|"matches globs"| picomatch
  pkg -->|"finds source, config, and test files"| fastGlob
  pkg -->|"applies gitignore rules"| ignoreLib
  pkg -->|"runs unit tests"| jest
  pkg -->|"compile-time Node types"| typesNode
  pkg -->|"compile-time picomatch types"| typesPicomatch
  pkg -->|"reads"| configFile
  pkg -->|"reads and rewrites"| sidecars
  pkg -->|"reads contract bytes"| contract

  style pkg fill:#cfe8ff,stroke:#7eb6e6
```

The light blue rectangle is `adr-fitness`. Parallelograms are third-party libraries. Arrows point from the thing that needs something to the thing it needs. Node and check modules are incoming. The libraries and the three data files are outgoing.

`package.json` declares one dependency: the peer `typescript`. `yaml`, `picomatch`, `fast-glob`, `ignore`, `jest`, `@types/node`, and `@types/picomatch` are imported or used by the Nx targets and are declared on the repository root `package.json`.

### Outgoing

**`typescript`** (runtime, peer `>=5.0.0`). `parse-module.ts` parses source files. `configs.ts` and `resolve.ts` use `ts.parseJsonConfigFileContent` and `ts.resolveModuleName`. `check-load.ts` transpiles check files with `ts.transpileModule`. The repository pins `5.9.3`.

**`yaml`** (runtime, `2.9.1`). `sidecar.ts` parses sidecar text with `parse`. `rehash.ts` writes a sidecar back with `stringify`.

**`picomatch`** (runtime, `4.0.2`). `discover.ts` tests paths against `testGlobs`. `query.ts` matches module, package, and config selectors.

**`fast-glob`** (runtime, `3.3.3`). `discover.ts` globs `sources`, `configFiles`, and nested `.gitignore` files. `tags.ts` globs `testGlobs`.

**`ignore`** (runtime, `7.0.14`). `discover.ts` builds one ignore set from the root and nested `.gitignore` files and drops ignored paths. It also ignores `node_modules`.

**`jest`** (test, `29.7.0`). The Nx `test` target runs Jest with `jest.config.cjs` and the shared `packageJest` preset. `ts-jest` compiles the specs. `@types/jest` types the test files. Both are repository devDependencies and serve that test run.

**`@types/node`** (compile, `22.17.0`). `tsconfig.lib.json` sets `"types": ["node"]` for `fs`, `path`, `vm`, `crypto`, and the other Node imports. `tsconfig.spec.json` sets `"types": ["jest", "node"]`. `tsconfig.json` references those two projects and lists no files of its own, so an editor assigns `*.spec.ts` to the spec project.

**`@types/picomatch`** (compile, `4.0.3`). Types for the `picomatch` import.

### Incoming

**Node.** The user runs `node tools/adr-fitness/dist/bin.js`. `bin.ts` calls `main` and sets the process exit code. `cli.ts` writes `check` and `rehash` text to stdout. Usage and unknown-command text go to stderr.

**Check modules.** A file in `checksDir` imports types from `"adr-fitness"`. `adr-fitness.d.ts` supplies those types to the check's compiler. At runtime `check-load.ts` resolves a `require("adr-fitness")` to a frozen empty object, so the import is type-only.

No other workspace package imports `adr-fitness` or lists it in `dependsOn`.

**`adr-fitness.config.json`.** Optional file in the project root passed to the CLI. `loadConfig` reads it. A missing file uses the defaults in `config.ts`.

**`*.fitness.yaml`.** One sidecar per ADR, in `adrDir`, named by replacing `.md` with `.fitness.yaml`. `loadProject` reads them. `runRehash` rewrites each paired sidecar in place.

**`api-contract.json`.** Shipped snapshot of `Query` results for `fixtures/api-contract-ref`. `runMetaChecks` and `runRehash` read its bytes and fold them into `checksHash`. `scripts/postbuild.mjs` copies the file into `dist/` so the built CLI can load it next to `dist/bin.js`.

## Components

Behavior lives in functions. `CheckTimeoutError` in `check-load.ts` is the only exported class. The arrows below are calls. Modules also import `types.ts` and `paths.ts`.

```mermaid
flowchart TB
  subgraph entry [Entry]
    bin["bin.ts"]
    cli["cli.ts"]
  end

  subgraph commands [Commands]
    checkCmd["check-cmd.ts"]
    rehash["rehash.ts"]
    report["report.ts"]
  end

  subgraph records [ADR records]
    config["config.ts"]
    load["load.ts"]
    sidecar["sidecar.ts"]
    decision["decision.ts"]
    meta["meta.ts"]
    tags["tags.ts"]
  end

  subgraph claims [Claim execution]
    checkRun["check-run.ts"]
    checkResolve["check-resolve.ts"]
    checkLoad["check-load.ts"]
    checksHash["checks-hash.ts"]
    hash["hash.ts"]
  end

  subgraph repo [Repo model]
    buildModel["build-model.ts"]
    discover["discover.ts"]
    configs["configs.ts"]
    parseModule["parse-module.ts"]
    resolveMod["resolve.ts"]
    model["model.ts"]
    query["query.ts"]
    pointer["json-pointer.ts"]
  end

  subgraph surface [Public types]
    api["api.ts"]
    checkApi["check-api.ts"]
    contract["api-contract.ts"]
  end

  bin --> cli
  cli --> checkCmd
  cli --> rehash
  checkCmd --> config
  checkCmd --> load
  checkCmd --> meta
  checkCmd --> buildModel
  checkCmd --> checkRun
  checkCmd --> report
  rehash --> config
  rehash --> load
  rehash --> decision
  rehash --> checkResolve
  rehash --> checksHash
  load --> sidecar
  meta --> decision
  meta --> checkResolve
  meta --> checksHash
  meta --> checkLoad
  meta --> tags
  checkRun --> checkLoad
  checkRun --> checkResolve
  checkRun --> query
  checkResolve --> parseModule
  checksHash --> hash
  decision --> hash
  buildModel --> discover
  buildModel --> configs
  buildModel --> parseModule
  buildModel --> resolveMod
  buildModel --> model
  query --> model
  query --> pointer
  configs --> pointer
  resolveMod --> configs
  api --> model
  api --> query
  api --> checkApi
  checkApi --> query
  contract --> query
```

`api-contract.ts` is off the CLI path. Tests call `computeApiContract` and compare it with `shippedApiContract`.

Named types other modules pass around:

```mermaid
flowchart TB
  subgraph project [Project records]
    ProjectConfig["ProjectConfig"]
    AdrFile["AdrFile"]
    Sidecar["Sidecar"]
    Claim["Claim"]
    ClaimKind["ClaimKind"]
    ClaimStatus["ClaimStatus"]
    LoadResult["LoadResult"]
    MetaFailure["MetaFailure"]
    Report["Report"]
    ClaimOutcome["ClaimOutcome"]
  end

  subgraph repoTypes [Repo model]
    RepoModel["RepoModel"]
    ModelPackage["ModelPackage"]
    ModelModule["ModelModule"]
    ModelConfig["ModelConfig"]
    ModelImport["ModelImport"]
    ModelCall["ModelCall"]
    ModelExport["ModelExport"]
    ImportTarget["ImportTarget"]
    ImportKind["ImportKind"]
    Evidence["Evidence"]
    JsonValue["JsonValue"]
    StatementKind["StatementKind"]
    DiscoveredPaths["DiscoveredPaths"]
    ParsedModuleFacts["ParsedModuleFacts"]
  end

  subgraph queryTypes [Query and checks]
    Query["Query"]
    QueryRun["QueryRun"]
    QueryRealm["QueryRealm"]
    SelectOptions["SelectOptions"]
    ImportOptions["ImportOptions"]
    Violation["Violation"]
    CheckType["Check"]
    ClosureResult["ClosureResult"]
    ClaimCheckResult["ClaimCheckResult"]
  end

  Sidecar --> Claim
  Claim --> ClaimKind
  Claim --> ClaimStatus
  LoadResult --> AdrFile
  LoadResult --> Sidecar
  LoadResult --> MetaFailure
  Report --> MetaFailure
  Report --> ClaimOutcome
  RepoModel --> ModelPackage
  RepoModel --> ModelModule
  RepoModel --> ModelConfig
  RepoModel --> ModelImport
  RepoModel --> ModelCall
  RepoModel --> ModelExport
  RepoModel --> StatementKind
  ModelPackage --> Evidence
  ModelModule --> Evidence
  ModelConfig --> Evidence
  ModelConfig --> JsonValue
  ModelImport --> ImportTarget
  ModelImport --> ImportKind
  ModelImport --> Evidence
  ModelCall --> Evidence
  ModelExport --> Evidence
  ParsedModuleFacts --> ModelCall
  ParsedModuleFacts --> ModelExport
  ParsedModuleFacts --> StatementKind
  QueryRun --> Query
  QueryRun --> QueryRealm
  Query --> SelectOptions
  Query --> ImportOptions
  Query --> ModelModule
  Query --> ModelPackage
  Query --> ModelConfig
  Query --> ModelImport
  Query --> ModelCall
  Query --> ModelExport
  Query --> ImportTarget
  Query --> StatementKind
  Query --> JsonValue
  CheckType --> Query
  CheckType --> Violation
  ClaimCheckResult --> Violation
```

`RegExp` on `ProjectConfig.adrPattern`, and TypeScript's `SourceFile` and `CompilerOptions`, stay off this diagram. `QueryRealm` holds the `Array` and `Object` constructors from the claim's `vm` context. `ClosureResult` and `DiscoveredPaths` carry strings.

### `bin.ts`

Starts the process. Calls `main` with `process.argv` after the node binary and the script path.

| Function | Responsibility |
| --- | --- |
| top-level `await main` | Exits with the code `main` returns. A thrown `Error` prints `error.message` to stderr and exits 1. Any other throw prints `String(error)` and exits 1. |

### `cli.ts`

Chooses a command from the first argument.

| Function | Responsibility |
| --- | --- |
| `main` | Missing argv writes usage to stderr and returns 2. `--help` and `-h` write the same line and return 0. `check` and `rehash` take an optional root, defaulting to `process.cwd()`, write the command text to stdout, and return its code. Any other word writes `unknown command: <name>` to stderr and returns 2. |

### `check-cmd.ts`

Runs `check`: load the project, meta-check it, build the repo model, evaluate claims, and format the report.

| Function | Responsibility |
| --- | --- |
| `runCheck` | Returns `{ code, text }`. Config, read, and model failures return code 2 and the error text. Otherwise code 1 when any meta-check failed or any claim is a `violation`, and code 0 when both are clear. |
| `claimOutcome` | Maps one `Claim` to a `ClaimOutcome`. `llm`, `manual`, and `none` copy `reason`. `superseded` copies `supersededBy` into `reason`. `spec: true` becomes status `spec`. An automated `check` claim becomes status `none` with reason `not evaluated: meta-check failure` when meta-checks failed. Otherwise it calls `runClaimCheck`. |

### `rehash.ts`

Rewrites `decisionHash` and, when a check file exists, `checksHash` on each sidecar that pairs with an ADR of the same number.

| Function | Responsibility |
| --- | --- |
| `runRehash` | Returns `{ code, text }`. Config and read failures return code 2. A missing decision section returns code 1 and names the ADR. A check-closure failure writes the new decision hash, keeps the previous `checksHash`, and returns code 1. A finished run returns code 0 and empty text. |

### `config.ts`

Turns the project root into a `ProjectConfig`.

| Type or function | Responsibility |
| --- | --- |
| `loadConfig` | Resolves `root` against `process.cwd()` when it is relative. Reads `adr-fitness.config.json` when it is present. A read or JSON failure throws. An `adrPattern` that is not a valid `RegExp` throws. Unknown JSON fields are ignored. |
| defaults | `adrDir` is `docs/adrs`, `adrPattern` is `^(\d+)-.+\.md$`, `decisionHeading` is `Decision`, `sources` is `**/*.ts` and `**/*.tsx`, `configFiles` is `**/package.json` and `**/tsconfig*.json`, `testGlobs` is `**/*.spec.ts` and `**/*.test.ts`, `checkTimeoutMs` is `5000`, and `testFunctions` is `it` and `test`. `checksDir` defaults to `<adrDir>/checks`. |

### `load.ts`

Lists `adrDir` and splits markdown from sidecars.

| Type or function | Responsibility |
| --- | --- |
| `LoadResult` | Holds sorted `adrs`, sorted valid `sidecars`, every sidecar path that was present, `loadErrors`, and an optional `readError`. |
| `loadProject` | A directory or file that cannot be read sets `readError` and stops. Markdown names that match `adrPattern` become `AdrFile` values. The first capture group is the ADR number. Each `*.fitness.yaml` goes through `parseSidecar`. A thrown parse becomes meta rule 2. A parsed `adr` that differs from the number in the file name is also rule 2, and that sidecar is left out of `sidecars`. |

### `sidecar.ts`

Validates one sidecar document and returns a frozen `Sidecar`.

| Function | Responsibility |
| --- | --- |
| `parseSidecar` | Parses YAML. The root may contain `adr`, `decisionHash`, `checksHash`, and `claims`. `decisionHash` and `checksHash` match `sha256:` plus 64 lowercase hex digits. `claims` is a non-empty array. |
| `validateClaim` | Requires `id`, `statement`, `kind`, and `status`. `kind` is `structure`, `config`, `output`, `cli`, or `judgment`. `automated` has exactly one of `check` or `spec: true`. `superseded` requires `supersededBy` and rejects `check` and `spec`. `llm`, `manual`, and `none` require `reason` and reject `check` and `spec`. |

### `decision.ts`

Hashes the decision section of an ADR.

| Function | Responsibility |
| --- | --- |
| `extractDecisionSection` | Finds a heading whose text equals `decisionHeading` and returns the body until the next heading of the same or higher level. Returns `null` when the heading is absent. |
| `normalizeWhitespace` | Collapses whitespace to single spaces and trims. |
| `decisionHash` | Hashes the normalized section with `sha256Hex`. Throws when the heading is absent. |

### `meta.ts`

Collects structural failures before claim functions run. `runCheck` prepends `loadErrors` (rule 2) to this list.

| Function | Responsibility |
| --- | --- |
| `compareAdr` | Orders ADR numbers numerically, then by path. An undefined number sorts after a defined one. `report.ts` uses it. |
| `runMetaChecks` | Returns failures for rules 1, 3, 4, 5, 6, 7, and 8, sorted by rule, ADR number, then message. Rule 2 stays on `LoadResult.loadErrors` and `runCheck` joins the two lists. An optional `apiContractBytes` replaces the shipped `api-contract.json` bytes. |

| Rule | What it checks |
| --- | --- |
| 1 | Every matched ADR has a sidecar, and every sidecar file has a matching markdown file. |
| 3 | Claim ids are unique across paired sidecars, and each id begins with `<adr>.`. |
| 4 | The ADR has a decision section, and `decisionHash` equals `decisionHash()`. |
| 5 | When `checksDir` exists, a check file and `checksHash` appear together, the closure resolves, and the hash equals `computeChecksHash`. |
| 6 | Function exports of `<adr>.ts` and the claim `check` names are the same set. |
| 7 | Every `spec: true` claim has a tagged test, and every tag names a claim id. |
| 8 | `supersededBy` names an ADR in the loaded set, and the supersession edges contain no cycle. |

Rule 5 and rule 6 run only when `checksDir` exists. A closure or evaluation failure on rule 5 or 6 skips the later checks for that ADR number.

### `report.ts`

Renders a `Report` as one text block.

| Function | Responsibility |
| --- | --- |
| `compareClaimId` | Orders claim ids by numeric dot-separated parts. |
| `formatReport` | Sorts meta lines and claim lines, then appends `summary: pass=… violation=… spec=… llm=… manual=… none=… superseded=…`. A violation line includes `file` and `line` when the outcome has them. |

### `types.ts`

Shared records for the ADR side of the tool. No functions.

| Type | Responsibility |
| --- | --- |
| `Claim` | One claim: `id`, `statement`, `kind`, `status`, and the status-specific fields. |
| `Sidecar` | Parsed sidecar plus the absolute `path` it was read from. |
| `AdrFile` | ADR number, absolute path, and markdown text. |
| `ProjectConfig` | Absolute root, ADR and check directories, globs, timeout, and test-function names. |
| `ClaimOutcome` | One evaluated claim: `pass`, `violation`, `spec`, or a status that carries a `reason`. |
| `MetaFailure` | Rule number, message, and optional ADR and file. |
| `Report` | Meta failures plus claim outcomes. `formatReport` prints it. |

### `check-run.ts`

Executes one exported check function against the repo model.

| Type or function | Responsibility |
| --- | --- |
| `ClaimCheckResult` | `pass`, `violation` with `Violation` values, or `error` with a message. |
| `runClaimCheck` | Loads `<checksDir>/<adrNumber>.ts`. A missing file, a bad closure, a load failure, a timeout, a thenable return, or a non-array return is `error`. A selection error or a check that inspected nothing is a `violation`. A violation array is returned as `violation` or `pass`. |

### `check-load.ts`

Transpiles check files to CommonJS and runs them in a fresh `vm` context.

| Type or function | Responsibility |
| --- | --- |
| `CheckTimeoutError` | Thrown when the check call exceeds `checkTimeoutMs`. The message is `timed out`. |
| `createClaimContext` | Creates an empty context, deletes `Date` and the globals in `ABSENT_GLOBALS` (`process`, `fetch`, `Buffer`, and the timer functions), and replaces `Math.random` with a throwing getter. Returns that context and its `Array` and `Object` as a `QueryRealm`. |
| `loadExport` | Evaluates the entry and its allowed closure. Returns the named export when it is a function. |
| `listFunctionExports` | Evaluates the same way and returns the names of function exports. `runMetaChecks` uses this for rule 6. |
| `callCheck` | Calls the function with the query inside the context, under the timeout. |
| `formatThrown` | Remaps a stack through the inline source map so frames point at the original TypeScript lines. |

`require("adr-fitness")` returns a frozen empty object. Any other non-relative specifier throws. A relative specifier must stay inside `checksDir` and inside the closure `resolveCheckClosure` recorded.

### `check-resolve.ts`

Walks relative imports starting at one check file.

| Type or function | Responsibility |
| --- | --- |
| `ClosureResult` | `{ ok: true, files }` in visit order, or `{ ok: false, message, file }`. |
| `resolveCheckClosure` | Parses each file with `parseModuleText`. The specifier `adr-fitness` is skipped. Any other bare specifier, a missing file, a file outside `checksDir`, or a parse error fails the closure. `.js` and extensionless specifiers map onto `.ts` and `.tsx` candidates. |

### `checks-hash.ts`

Hashes the files a check file pulls in, together with the API contract.

| Function | Responsibility |
| --- | --- |
| `computeChecksHash` | Sorts the closure by path relative to `checksDir`. Feeds `sha256OfRecords` an empty-path record of the contract bytes, then one record per file. |

### `hash.ts`

SHA-256 with a `sha256:` prefix.

| Function | Responsibility |
| --- | --- |
| `sha256Hex` | Hashes a UTF-8 string. `decisionHash` uses it. |
| `sha256OfRecords` | Hashes a sequence of path and content pairs. Each path and each body is preceded by its length as an 8-byte big-endian integer. |

### `tags.ts`

Scans test files for claim ids in test titles.

| Function | Responsibility |
| --- | --- |
| `collectClaimTags` | Globs `testGlobs`, skipping `node_modules`. A call counts when its callee is one of `testFunctions`, every property access is `only` or `each`, the first argument is a string, and some argument is a function. A callee such as `xit` or `xtest` does not count. Each `[<digits>.<non-zero>]` in the title maps to the file's path relative to the root. |

### `build-model.ts`

Assembles a frozen `RepoModel` and rejects one that disagrees with itself.

| Function | Responsibility |
| --- | --- |
| `buildModel` | Calls `discoverPaths` and `parseConfigFiles`, parses each source with `parseModuleText`, resolves every import with `resolveImportTarget`, then `sortModel` and `deepFreeze`. Returns `{ ok: false, error }` on a read, parse, config, or coherence failure. |
| `assertModelCoherence` | Checks that packages match `package.json` configs, that `compilerOptions` match a fresh TypeScript parse, that every import, call, export, and statement key names a module, and that statement counts agree with import records. |

### `discover.ts`

Selects the files the model is built from.

| Type or function | Responsibility |
| --- | --- |
| `DiscoveredPaths` | Absolute `sources` and `configs`, each sorted by path relative to the root. |
| `discoverPaths` | Globs `sources` and `configFiles`. Both lists drop `node_modules` and gitignored paths. Sources also drop files under `checksDir` and paths matching `testGlobs`. Nested `.gitignore` files apply only inside their directory. |

### `configs.ts`

Reads JSON configs into `ModelConfig` and `ModelPackage` values.

| Function | Responsibility |
| --- | --- |
| `parseConfigFiles` | Parses each file with `ts.parseConfigFileTextToJson`. A `tsconfig` file also stores `compilerOptions` from `ts.parseJsonConfigFileContent`, following `extends` through the files already discovered. A `package.json` with a string `name` becomes a `ModelPackage` whose dependency maps keep string values only. |
| `compilerOptionsJson` | Copies compiler options through JSON so the stored object is plain data. Fills `baseUrl` from `pathsBasePath` when `baseUrl` is absent, and drops `configFilePath` and `pathsBasePath`. |

### `parse-module.ts`

Walks one TypeScript file with the compiler API.

| Type or function | Responsibility |
| --- | --- |
| `ParsedModuleFacts` | Imports without a resolved target, call sites, exports, and one `StatementKind` per top-level statement. |
| `parseModuleText` | Records static imports, re-exports, `import = require`, dynamic `import()`, and `require()` calls. Records every call expression's callee text. Records exported names, including `export *` and default export assignment. Returns `{ error }` when the file has parse diagnostics. |

### `resolve.ts`

Turns a specifier into an `ImportTarget`.

| Function | Responsibility |
| --- | --- |
| `governingTsconfigPath` | Walks from the importing file toward the root and returns the nearest `tsconfig.json` that is in the model. |
| `effectiveTsconfig` | Starts from the governing `tsconfig.json`. When that config is solution-style (non-empty `references`, `files: []`, and no `include`), follows its references in order, depth first, and returns the first referenced config in the model whose `files`, `include`, and `exclude` cover the module (`tsconfigCoversModule`). A reference that names a directory means that directory's `tsconfig.json`. When no reference covers the module, the governing config is used. |
| `resolveImportTarget` | Calls `ts.resolveModuleName` with the `compilerOptions` of `effectiveTsconfig`, or the default options when no config governs the file. A resolved path that is in the module set becomes `{ kind: "module" }`. A `.js` specifier that lands on `.ts` or `.tsx` counts only when `module` and `moduleResolution` are both `Node16` or both `NodeNext`, or when `moduleResolution` is `Bundler`. A Node builtin becomes `{ kind: "external" }` with a `node:` name. Any other bare specifier becomes `{ kind: "external" }` named by its package. Anything left is `{ kind: "unresolved" }`. |

### `model.ts`

The repo model and the two functions that finish it.

| Type or function | Responsibility |
| --- | --- |
| `RepoModel` | Packages, modules, configs, imports, calls, exports, and a map from module path to statement kinds. |
| `JsonValue` | JSON data stored on a `ModelConfig`. |
| `Evidence` | A relative file path and a 1-based line. |
| `ModelModule` | Relative path, enclosing package name or `null`, and evidence. |
| `ModelPackage` | Package name, directory relative to the root, and string dependency maps. |
| `ModelConfig` | Relative path, raw JSON, optional `compilerOptions`, and evidence. |
| `ModelImport` | From-path, specifier, resolved `ImportTarget`, kind, `typeOnly`, and evidence. |
| `ImportKind` | `static`, `dynamic`, `require`, or `reexport`. |
| `ImportTarget` | `module` with a path, `external` with a name, or `unresolved`. |
| `ModelCall` | Module, callee text, and evidence. |
| `ModelExport` | Module, exported name, the `from` specifier or `null`, and evidence. |
| `StatementKind` | `import`, `reexport`, `export`, `declaration`, `expression`, or `other`. |
| `deepFreeze` | Freezes the model, including nested arrays and maps. |
| `sortModel` | Orders every collection by `comparePath`, then by line and name. |

### `query.ts`

The object a check function receives. Results are copied with the claim realm's `Array` and `Object`, then frozen.

| Type or function | Responsibility |
| --- | --- |
| `Query` | `modules`, `packages`, `configs`, `configValue`, `importsFrom`, `importersOf`, `callsIn`, `exportsOf`, and `statementsOf`. |
| `SelectOptions` | `allowEmpty` suppresses the empty-selection failure for subject selectors. |
| `ImportOptions` | `typeOnly` is `include` (the default), `exclude`, or `only`. |
| `QueryRealm` | Constructors used to allocate the arrays and objects handed to the check. |
| `QueryRun` | The `query`, plus `inspectedSomething` and `selectionError` for `runClaimCheck` to read after the call. |
| `createQuery` | Builds a `Query` over one `RepoModel`. `modules`, `packages`, `configs`, and `configValue` are subject selectors: an empty match sets `selectionError` to `selection matched nothing` unless `allowEmpty` is set, and a non-empty match sets `inspectedSomething`. The other methods filter and do not change those flags. `callsIn` matches callee text exactly. |

### `json-pointer.ts`

Reads a JSON Pointer out of a `JsonValue`.

| Function | Responsibility |
| --- | --- |
| `readPointer` | Walks `/`-separated tokens, unescaping `~1` and `~0`. An empty pointer throws. A pointer that does not start with `/`, or a missing token, returns `undefined`. Array tokens must be canonical indexes. |

### `paths.ts`

Path helpers used across the package.

| Function | Responsibility |
| --- | --- |
| `toPosix` | Replaces backslashes with `/`. |
| `comparePath` | Orders two paths after `toPosix`. |
| `relativePosix` | `path.relative` from a root, in posix form. |

### `check-api.ts`

The two names a check function is written against.

| Type | Responsibility |
| --- | --- |
| `Violation` | `message` plus optional `file` and `line`. |
| `Check` | `(query: Query) => readonly Violation[]`. |

### `api.ts`

Re-exports the public types. It exports no values. `ModelModule`, `ModelPackage`, `ModelConfig`, `ModelImport`, `ModelCall`, and `ModelExport` are exported as `Module`, `Package`, `Config`, `Import`, `Call`, and `Export`.

### `api-contract.ts`

Produces the JSON snapshot that `checksHash` binds check files to.

| Function | Responsibility |
| --- | --- |
| `computeApiContract` | Builds a `Query` over a `RepoModel` with the host `Array` and `Object`, runs a fixed set of selectors, and returns canonical JSON. Paths inside `fixtures/api-contract-ref` are rewritten to that relative prefix. |
| `shippedApiContract` | Reads `api-contract.json` beside this module as text. |

### `adr-fitness.d.ts`

Declares module `"adr-fitness"` with the same public types `api.ts` re-exports: `JsonValue`, `Evidence`, `Module`, `Package`, `Config`, `ImportKind`, `ImportTarget`, `Import`, `Call`, `Export`, `StatementKind`, `SelectOptions`, `ImportOptions`, `Query`, `Violation`, and `Check`. Check files point their TypeScript `paths` at this file. The CLI loads the `.json` contract, not this declaration.

## Flows

### `main`

The user runs `node tools/adr-fitness/dist/bin.js` with one command. `bin.ts` passes the arguments after the script path to `main`. `main` either answers from `cli.ts` or delegates to `runCheck` or `runRehash`.

```mermaid
flowchart TD
  start([User runs node dist/bin.js]) --> callMain["bin.ts calls main"]
  callMain --> branch{first argument}
  branch -->|absent| usageFail["main writes usage to stderr and returns 2"]
  branch -->|--help or -h| usageOk["main writes usage to stderr and returns 0"]
  branch -->|check| checkPath["main calls runCheck"]
  branch -->|rehash| rehashPath["main calls runRehash"]
  branch -->|anything else| unknown["main writes unknown command to stderr and returns 2"]
  checkPath --> stdout["cli writes the text to stdout and bin exits with the code"]
  rehashPath --> stdout
```

Usage text is `Usage: adr-fitness <check|rehash> [args]`. The root argument, when present, is `argv[1]`. When it is absent, both commands use `process.cwd()`. A throw from `main` skips this dispatch: `bin.ts` writes the error message to stderr and exits 1.

### `runCheck`

`main` calls `runCheck` for the `check` command and writes the returned text to stdout.

1. `loadConfig` reads `adr-fitness.config.json`. A throw becomes code 2.
2. `loadProject` reads `adrDir`. A `readError` becomes code 2. Sidecar problems stay on `loadErrors` as rule 2.
3. `runMetaChecks` walks pairing, claim ids, decision hashes, check closures, exported functions, spec tags, and supersession links.
4. `buildModel` discovers sources and configs, parses them, and resolves imports. A model error becomes code 2 and the report is not printed.
5. `claimOutcome` records every claim. Automated `check` claims call `runClaimCheck` only when `loadErrors` and the `runMetaChecks` list are both empty. `spec: true` stays `spec` either way.
6. `formatReport` prints meta lines, claim lines, and the summary. The exit code is 1 when that combined meta list is non-empty or any claim is a `violation`, and 0 otherwise.

```mermaid
sequenceDiagram
  actor User
  participant Bin as bin
  participant Cli as cli
  participant Cmd as check-cmd
  participant Cfg as config
  participant Load as load
  participant Side as sidecar
  participant Meta as meta
  participant Build as build-model
  participant Run as check-run
  participant Rep as report

  User->>Bin: node dist/bin.js check [root]
  Bin->>Cli: main(argv)
  Cli->>Cmd: runCheck(root)
  Cmd->>Cfg: loadConfig(root)
  alt config throws
    Cfg-->>Cmd: Error
    Cmd-->>Cli: code 2, error text
  else config loaded
    Cfg-->>Cmd: ProjectConfig
    Cmd->>Load: loadProject(cfg)
    Load->>Side: parseSidecar
    Side-->>Load: Sidecar or throw
    alt readError
      Load-->>Cmd: readError
      Cmd-->>Cli: code 2, error text
    else project loaded
      Load-->>Cmd: LoadResult
      Cmd->>Meta: runMetaChecks(cfg, loaded)
      Meta-->>Cmd: MetaFailure[]
      Cmd->>Build: buildModel(cfg)
      alt model error
        Build-->>Cmd: error
        Cmd-->>Cli: code 2, error text
      else model built
        Build-->>Cmd: RepoModel
        loop each claim
          Cmd->>Cmd: claimOutcome
          opt automated check and no meta failure
            Cmd->>Run: runClaimCheck
            Run-->>Cmd: ClaimCheckResult
          end
        end
        Cmd->>Rep: formatReport
        Rep-->>Cmd: text
        Cmd-->>Cli: code 0 or 1, report
      end
    end
  end
  Cli-->>User: stdout text
  Bin-->>User: process.exit(code)
```

`runClaimCheck` is the body of an automated claim:

1. Find `<checksDir>/<adrNumber>.ts`. A missing file is an error.
2. `resolveCheckClosure` collects the relative imports. A failed closure is an error.
3. `createClaimContext` builds the `vm` realm. `createQuery` binds that realm to the `RepoModel`.
4. `loadExport` transpiles the closure and reads the named function. `callCheck` invokes it with the timeout.
5. A thenable, a timeout, or a thrown error is an error. `selectionError` and a check that never selected a subject are violations. An array of violations is a pass when empty, and a violation otherwise.

```mermaid
sequenceDiagram
  participant Cmd as check-cmd
  participant Run as check-run
  participant Resolve as check-resolve
  participant Parse as parse-module
  participant Load as check-load
  participant Query as query

  Cmd->>Run: runClaimCheck
  Run->>Resolve: resolveCheckClosure
  Resolve->>Parse: parseModuleText
  Parse-->>Resolve: ParsedModuleFacts
  Resolve-->>Run: ClosureResult
  Run->>Load: createClaimContext
  Load-->>Run: context, QueryRealm
  Run->>Query: createQuery(model, realm)
  Query-->>Run: QueryRun
  Run->>Load: loadExport
  Load-->>Run: function
  Run->>Load: callCheck
  Load-->>Run: return value
  Run-->>Cmd: ClaimCheckResult
```

A violation outcome keeps the first violation's `file` and `line`. Later violation messages are joined onto that line with `"; "`.

### `runRehash`

`main` calls `runRehash` for the `rehash` command. The function is synchronous. It edits sidecars in place and prints nothing when every paired ADR has a decision section and every existing check file closes.

1. `loadConfig` and `loadProject` run as in `runCheck`. Either failure returns code 2.
2. The command reads `api-contract.json` from beside the compiled module.
3. For each sidecar whose markdown pair exists and whose `adr` equals that file's number, in ADR order:
   - `extractDecisionSection` must find `decisionHeading`. A miss returns code 1 and names the ADR. Sidecars already written in this loop stay written.
   - `decisionHash` computes the new decision hash.
   - When `<checksDir>/<adr>.ts` is absent, the rewrite omits `checksHash`.
   - When the file exists, `resolveCheckClosure` and `computeChecksHash` produce `checksHash`. A failed closure still writes the new decision hash and the previous `checksHash`, then returns code 1.
   - `stringify` writes the sidecar: `adr`, `decisionHash`, `checksHash` when present, and the claims.
4. Sidecars with no paired ADR, or with an `adr` that disagrees with the file number, are skipped.
5. A finished loop returns code 0 and an empty string.

```mermaid
sequenceDiagram
  actor User
  participant Bin as bin
  participant Cli as cli
  participant Rehash as rehash
  participant Cfg as config
  participant Load as load
  participant Decision as decision
  participant Resolve as check-resolve
  participant Hash as checks-hash

  User->>Bin: node dist/bin.js rehash [root]
  Bin->>Cli: main(argv)
  Cli->>Rehash: runRehash(root)
  Rehash->>Cfg: loadConfig(root)
  alt config throws
    Cfg-->>Rehash: Error
    Rehash-->>Cli: code 2, error text
  else config loaded
    Cfg-->>Rehash: ProjectConfig
    Rehash->>Load: loadProject(cfg)
    alt readError
      Load-->>Rehash: readError
      Rehash-->>Cli: code 2, error text
    else project loaded
      Load-->>Rehash: LoadResult
      Rehash->>Rehash: read api-contract.json
      loop each paired sidecar
        Rehash->>Decision: extractDecisionSection
        alt no decision section
          Decision-->>Rehash: null
          Rehash-->>Cli: code 1, ADR path
        else section present
          Decision-->>Rehash: section text
          Rehash->>Decision: decisionHash
          Decision-->>Rehash: sha256 hash
          alt check file exists
            Rehash->>Resolve: resolveCheckClosure
            alt closure fails
              Resolve-->>Rehash: message
              Rehash->>Rehash: write sidecar, keep checksHash
              Rehash-->>Cli: code 1, message
            else closure ok
              Resolve-->>Rehash: files
              Rehash->>Hash: computeChecksHash
              Hash-->>Rehash: checksHash
              Rehash->>Rehash: write sidecar
            end
          else no check file
            Rehash->>Rehash: write sidecar without checksHash
          end
        end
      end
      Rehash-->>Cli: code 0, empty text
    end
  end
  Cli-->>User: stdout text
  Bin-->>User: process.exit(code)
```

### `checksHash` and the API contract

`checksHash` records two facts together: the text of a check file and its helpers, and the `Query` behavior shipped with this build of adr-fitness. `check` recomputes that digest and compares it with the sidecar. A match means both facts are unchanged since `rehash` wrote the sidecar. A mismatch means one of them changed. The message does not say which.

`decisionHash` is a different value. It covers the ADR's decision section only.

#### The snapshot

`fixtures/api-contract-ref` is a small sample project. It stays in the repository. It is not copied into `dist/`.

`src/api-contract.json` is the saved result of running `Query` on that project. `computeApiContract` builds a `Query` over the fixture's model, calls every `Query` method, and returns canonical JSON. One test builds the fixture again and requires the new text to equal the committed file byte for byte. A change in what those calls return fails that test until `src/api-contract.json` is updated.

The CLI does not rebuild this file. `scripts/postbuild.mjs` copies it to `dist/api-contract.json`. `runMetaChecks` and `runRehash` read that copy with `readFileSync(new URL("./api-contract.json", import.meta.url))`. Every machine running this build therefore hashes the same contract bytes.

A change inside adr-fitness that leaves those `Query` results the same leaves the JSON unchanged. Existing `checksHash` values stay valid. A change that alters a result, such as an extra field on a module or a different config value, changes the JSON. After that build is shipped, every stored `checksHash` is stale until `rehash` writes a new one.

#### What the hash contains

`computeChecksHash` feeds `sha256OfRecords` these records, in order:

1. The raw bytes of `api-contract.json`, with an empty path.
2. One record per file in the check closure. The path is relative to `checksDir`. The body is the file bytes. The files are sorted by that relative path.

`resolveCheckClosure` starts at `docs/adrs/checks/<adr>.ts` and follows relative imports that stay inside `checksDir`. The specifier `"adr-fitness"` is skipped. Any other non-relative import fails the closure. For ADR 001 the closure is often only `001.ts`. If `001.ts` imports `./helper.ts`, both files are in the hash.

The project's own sources are not in the hash. A check reads them later, through `Query`, when the claim runs. Editing `src/a.ts` can change a claim from pass to violation and leave `checksHash` the same.

#### When it is written

`runRehash` reads the shipped contract once, then walks paired sidecars. For each one it writes a new `decisionHash`. The `checksHash` field depends on the check file:

| Check file | Closure | What `rehash` writes |
| --- | --- | --- |
| absent | — | The sidecar omits `checksHash`. |
| present | resolves | A new `checksHash` from the contract and the closure. |
| present | fails | The new `decisionHash`, and the previous `checksHash`. The command then exits 1. |

Sidecars already written in that loop stay written. A sidecar with no paired ADR is skipped.

#### When it is checked

`runCheck` calls `runMetaChecks` before any claim function runs. Rule 5 runs only when `checksDir` exists. It reads the same shipped contract, resolves the same closure, and recomputes `computeChecksHash`.

| Check file | Closure | `checksHash` on the sidecar | Rule 5 |
| --- | --- | --- | --- |
| absent | — | absent | No hash failure for this ADR. |
| absent | — | present | `checksHash without a check file`. |
| present | fails | absent | `missing checksHash`, and the closure message. |
| present | fails | present | The closure message. The stored hash is not compared. |
| present | resolves | absent | `missing checksHash`. |
| present | resolves | equal to the new digest | The hash passes. |
| present | resolves | different | `checksHash is stale; run adr-fitness rehash`. |

A stale hash, a missing hash, or a closure failure is a meta-check failure. `runCheck` still lists each claim, but an automated claim becomes `none` with reason `not evaluated: meta-check failure`. The check function does not run. The exit code is 1.

```mermaid
flowchart TD
  start["runCheck reaches rule 5"] --> dir{"checksDir exists?"}
  dir -->|no| skip["rules 5 and 6 do not run"]
  dir -->|yes| file{"check file exists?"}
  file -->|no| stored{"sidecar has checksHash?"}
  stored -->|no| clear["no rule 5 failure"]
  stored -->|yes| orphan["checksHash without a check file"]
  file -->|yes| close{"closure resolves?"}
  close -->|no| bad["closure message"]
  close -->|yes| has{"sidecar has checksHash?"}
  has -->|no| missing["missing checksHash"]
  has -->|yes| same{"digest equals checksHash?"}
  same -->|yes| ok["rule 5 hash passes"]
  same -->|no| stale["checksHash is stale"]
```

When the file exists and the hash is missing, rule 5 also reports a closure failure if the closure fails. The diagram shows the hash comparison that runs only after the closure resolves.

#### Examples

The sidecar for an automated claim looks like this. The digests below are placeholders.

```yaml
adr: "001"
decisionHash: "sha256:9d3f…"
checksHash: "sha256:8a4f…"
claims:
  - id: "001.1"
    statement: "No module under src/** imports node:fs."
    kind: structure
    status: automated
    check: noFs
```

**The hash matches.** `dist/api-contract.json` and `docs/adrs/checks/001.ts` are the same bytes that `rehash` hashed. Rule 5 passes. `noFs` runs against the project's current model. If `src/a.ts` does not import `node:fs`, the claim line is `001.1 pass`.

**The check file changed.** Someone edits `001.ts`. The closure bytes changed, so the new digest differs from `checksHash`. `check` does not call `noFs`. The report contains:

```
5 docs/adrs/001-example.fitness.yaml: checksHash is stale; run adr-fitness rehash
001.1 none not evaluated: meta-check failure
summary: pass=0 violation=0 spec=0 llm=0 manual=0 none=1 superseded=0
```

`rehash` writes the new digest. The next `check` compares equal and runs `noFs`.

**The project source changed.** Someone adds `import "node:fs"` to `src/a.ts` and leaves `001.ts` alone. `checksHash` still matches, because `src/a.ts` is not an input. Rule 5 passes, `noFs` runs, and the claim is a violation. That is the check observing the project, not a stale hash.

**`Query` changed.** A new adr-fitness build returns a different `configValue` for the sample project. The contract test fails until `src/api-contract.json` is updated and the build copies it to `dist/`. In a project whose `001.ts` did not change, `check` still prints `checksHash is stale`. `rehash` is the step that accepts the new `Query` behavior and stores the new digest. The following `check` then runs the same `noFs` function against that new behavior.

That contract test is not rule 5. The test runs `computeApiContract` on `fixtures/api-contract-ref` and compares the text with the committed `src/api-contract.json`. It fails in this repository when those results changed and the file was not updated. Rule 5 never rebuilds the JSON. It hashes the bytes already copied to `dist/` together with the check files.

A change in adr-fitness shows up in `api-contract.json` only when one of those recorded results changes. Other behavior can change while the file stays the same, and then an existing `checksHash` still matches. A `Query` case the sample never calls is one such change. So is anything outside the snapshot: report text, the other meta-check rules, the check runner, `decisionHash`, and `rehash` itself.
