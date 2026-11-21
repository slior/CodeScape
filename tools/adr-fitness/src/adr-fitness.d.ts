/**
 * Types a check file imports from `"adr-fitness"`.
 * A check tsconfig points `paths` at this file. The names and shapes match `api.ts`.
 */
declare module "adr-fitness" {
  /**
   * One JSON value, including nested arrays and objects.
   */
  export type JsonValue =
    | null
    | boolean
    | number
    | string
    | readonly JsonValue[]
    | { readonly [key: string]: JsonValue };

  /**
   * File and line of one recorded fact. Paths are relative to the project root.
   */
  export interface Evidence {
    /** Path relative to the project root. */
    readonly file: string;
    /** 1-based line. */
    readonly line: number;
  }

  /**
   * A TypeScript source file in the repository model.
   */
  export interface Module {
    /** Path relative to the project root. */
    readonly path: string;
    /** Package that contains this file, or `null` when no package does. */
    readonly package: string | null;
    /** The file itself. `line` is 1. */
    readonly at: Evidence;
  }

  /**
   * A package taken from a `package.json` whose `name` is a string.
   */
  export interface Package {
    readonly name: string;
    /** Directory of the `package.json`, relative to the project root. */
    readonly directory: string;
    /** `dependencies` entries whose values are strings. */
    readonly dependencies: { readonly [name: string]: string };
    /** `devDependencies` entries whose values are strings. */
    readonly devDependencies: { readonly [name: string]: string };
    /** `peerDependencies` entries whose values are strings. */
    readonly peerDependencies: { readonly [name: string]: string };
    /** The `package.json`. `line` is 1. */
    readonly at: Evidence;
  }

  /**
   * One discovered JSON config file.
   */
  export interface Config {
    /** Path relative to the project root. */
    readonly path: string;
    /** Parsed JSON text of the file. */
    readonly raw: JsonValue;
    /** Present for a tsconfig, after `extends` has been followed. */
    readonly compilerOptions?: { readonly [key: string]: JsonValue };
    /** The config file. `line` is 1. */
    readonly at: Evidence;
  }

  /**
   * How an import was written.
   * `static` is an import declaration, `dynamic` is `import()`, `require` is `require()` or `import = require()`, and `reexport` is `export … from`.
   */
  export type ImportKind = "static" | "dynamic" | "require" | "reexport";

  /**
   * Where a specifier resolved.
   * `module` names a file in the model, `external` names a package or a `node:` builtin, and `unresolved` is anything left.
   */
  export type ImportTarget =
    | { readonly kind: "module"; readonly path: string }
    | { readonly kind: "external"; readonly name: string }
    | { readonly kind: "unresolved" };

  /**
   * One import or re-export specifier recorded from a source file.
   */
  export interface Import {
    /** Module path that contains this import. */
    readonly from: string;
    /** Specifier text as written. */
    readonly specifier: string;
    readonly target: ImportTarget;
    readonly kind: ImportKind;
    /** `true` for `import type` and `export type`. */
    readonly typeOnly: boolean;
    readonly at: Evidence;
  }

  /**
   * One call expression recorded from a source file.
   */
  export interface Call {
    /** Module path that contains the call. */
    readonly module: string;
    /** Callee text, matched exactly by `callsIn`. */
    readonly callee: string;
    readonly at: Evidence;
  }

  /**
   * One exported name recorded from a source file.
   */
  export interface Export {
    /** Module path that contains the export. */
    readonly module: string;
    /** Exported name. `*` is `export *`, and `default` is a default export. */
    readonly name: string;
    /** Re-export specifier, or `null` when the name is declared in this module. */
    readonly from: string | null;
    readonly at: Evidence;
  }

  /**
   * Kind of one top-level statement, in source order.
   * `import` is an import declaration. `reexport` is `export … from`. `export` is an export with no module specifier.
   * `declaration` covers `import =`, and variable, function, class, interface, type, enum, and module declarations.
   * `expression` is an expression statement. `other` is anything else.
   */
  export type StatementKind =
    | "import"
    | "reexport"
    | "export"
    | "declaration"
    | "expression"
    | "other";

  /**
   * Options for a subject selector: `modules`, `packages`, `configs`, and `configValue`.
   * An empty match fails the claim unless `allowEmpty` is set. A non-empty match counts as inspecting the model.
   */
  export type SelectOptions = {
    /** When `true`, an empty match is not a failure. */
    readonly allowEmpty?: boolean;
  };

  /**
   * Options for `importsFrom` and `importersOf`.
   * `typeOnly` defaults to `include`.
   */
  export type ImportOptions = {
    /**
     * `include` keeps every import, `exclude` drops type-only imports, and `only` keeps type-only imports.
     */
    readonly typeOnly?: "include" | "exclude" | "only";
  };

  /**
   * Read-only view of the repository model passed to a check.
   * Subject selectors are `modules`, `packages`, `configs`, and `configValue`. The other methods filter and do not change the empty-selection result.
   */
  export interface Query {
    /**
     * Modules whose path matches a picomatch glob.
     *
     * @param globs - One glob, or a list of globs.
     * @param options - Empty-match behavior. See `SelectOptions`.
     * @returns Matches ordered by path.
     */
    modules(globs: string | readonly string[], options?: SelectOptions): readonly Module[];
    /**
     * Packages whose name matches a picomatch glob.
     *
     * @param names - One glob, or a list of globs.
     * @param options - Empty-match behavior. See `SelectOptions`.
     * @returns Matches ordered by directory, then name.
     */
    packages(names: string | readonly string[], options?: SelectOptions): readonly Package[];
    /**
     * Configs whose path matches a picomatch glob.
     *
     * @param globs - One glob, or a list of globs.
     * @param options - Empty-match behavior. See `SelectOptions`.
     * @returns Matches ordered by path.
     */
    configs(globs: string | readonly string[], options?: SelectOptions): readonly Config[];
    /**
     * One JSON value from the first config whose path matches `file`.
     * A missing file or pointer is an empty selection. A stored JSON `null` is a present value.
     *
     * @param file - Picomatch glob for the config path.
     * @param pointer - JSON Pointer. `~1` is `/` and `~0` is `~`.
     * @param options - Empty-match behavior. See `SelectOptions`.
     * @returns The value, or `undefined` when the file or pointer is missing.
     */
    configValue(file: string, pointer: string, options?: SelectOptions): JsonValue | undefined;
    /**
     * Imports written in the given modules.
     *
     * @param modules - Modules whose `path` selects the imports.
     * @param options - Which type-only imports to keep. See `ImportOptions`.
     * @returns Matches ordered by source path, line, specifier, then kind.
     */
    importsFrom(modules: readonly Module[], options?: ImportOptions): readonly Import[];
    /**
     * Imports that resolve to `target`.
     *
     * @param target - Module path, external name, or `unresolved`. Comparison is by `kind` and, when present, `path` or `name`.
     * @param options - Which type-only imports to keep. See `ImportOptions`.
     * @returns Matches ordered by source path, line, specifier, then kind.
     */
    importersOf(target: ImportTarget, options?: ImportOptions): readonly Import[];
    /**
     * Calls in the given modules whose callee text is one of `callees`.
     *
     * @param modules - Modules whose `path` selects the calls.
     * @param callees - One callee string, or a list. Matching is exact.
     * @returns Matches ordered by module path, line, then callee.
     */
    callsIn(modules: readonly Module[], callees: string | readonly string[]): readonly Call[];
    /**
     * Exports of the given modules.
     *
     * @param modules - Modules whose `path` selects the exports.
     * @returns Matches ordered by module path, then name.
     */
    exportsOf(modules: readonly Module[]): readonly Export[];
    /**
     * Top-level statement kinds of one module, in source order.
     *
     * @param module - Module whose `path` selects the statements.
     * @returns The kinds, or an empty list when the module has none recorded.
     */
    statementsOf(module: Module): readonly StatementKind[];
  }

  /**
   * One problem a check reports. `file` and `line` locate it in the project when they are set.
   */
  export interface Violation {
    readonly message: string;
    /** Path relative to the project root. */
    readonly file?: string;
    /** 1-based line. */
    readonly line?: number;
  }

  /**
   * A claim check. Return an empty list when the claim holds.
   *
   * @param query - The repository model for this run.
   * @returns Violations. An empty list is a pass.
   */
  export type Check = (query: Query) => readonly Violation[];
}
