import picomatch from "picomatch";
import { readPointer } from "./json-pointer.js";
import {
  deepFreeze,
  IMPORT_TARGET_KIND,
  type ImportTarget,
  type JsonValue,
  type ModelCall,
  type ModelConfig,
  type ModelExport,
  type ModelImport,
  type ModelModule,
  type ModelPackage,
  type RepoModel,
  type StatementKind,
} from "./model.js";
import { comparePath } from "./paths.js";

/**
 * One pattern, or a list of patterns.
 * Subject selectors match each pattern as a picomatch glob. `callsIn` matches each string against callee text exactly.
 */
export type MatchPatterns = string | readonly string[];

/**
 * Options for a subject selector: `modules`, `packages`, `configs`, and `configValue`.
 * An empty match fails the claim unless `allowEmpty` is set. A non-empty match counts as inspecting the model.
 */
export type SelectOptions = {
  /** When `true`, an empty match is not a failure. */
  readonly allowEmpty?: boolean;
};

/**
 * How `importsFrom` and `importersOf` treat type-only imports.
 * `include` keeps every import, `exclude` drops type-only imports, and `only` keeps type-only imports.
 */
export const TYPE_ONLY = {
  INCLUDE: "include",
  EXCLUDE: "exclude",
  ONLY: "only",
} as const;

/**
 * How `importsFrom` and `importersOf` treat type-only imports.
 */
export type TypeOnly = (typeof TYPE_ONLY)[keyof typeof TYPE_ONLY];

/**
 * Options for `importsFrom` and `importersOf`.
 * `typeOnly` defaults to `include`.
 */
export type ImportOptions = {
  /** Which type-only imports to keep. See `TypeOnly`. */
  readonly typeOnly?: TypeOnly;
};

/**
 * Read-only view of one repository model.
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
  modules(globs: MatchPatterns, options?: SelectOptions): readonly ModelModule[];
  /**
   * Packages whose name matches a picomatch glob.
   *
   * @param names - One glob, or a list of globs.
   * @param options - Empty-match behavior. See `SelectOptions`.
   * @returns Matches ordered by directory, then name.
   */
  packages(names: MatchPatterns, options?: SelectOptions): readonly ModelPackage[];
  /**
   * Configs whose path matches a picomatch glob.
   *
   * @param globs - One glob, or a list of globs.
   * @param options - Empty-match behavior. See `SelectOptions`.
   * @returns Matches ordered by path.
   */
  configs(globs: MatchPatterns, options?: SelectOptions): readonly ModelConfig[];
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
  importsFrom(modules: readonly ModelModule[], options?: ImportOptions): readonly ModelImport[];
  /**
   * Imports that resolve to `target`.
   *
   * @param target - Module path, external name, or `unresolved`. Comparison is by `kind` and, when present, `path` or `name`.
   * @param options - Which type-only imports to keep. See `ImportOptions`.
   * @returns Matches ordered by source path, line, specifier, then kind.
   */
  importersOf(target: ImportTarget, options?: ImportOptions): readonly ModelImport[];
  /**
   * Calls in the given modules whose callee text is one of `callees`.
   *
   * @param modules - Modules whose `path` selects the calls.
   * @param callees - One callee string, or a list. Matching is exact.
   * @returns Matches ordered by module path, line, then callee.
   */
  callsIn(modules: readonly ModelModule[], callees: MatchPatterns): readonly ModelCall[];
  /**
   * Exports of the given modules.
   *
   * @param modules - Modules whose `path` selects the exports.
   * @returns Matches ordered by module path, then name.
   */
  exportsOf(modules: readonly ModelModule[]): readonly ModelExport[];
  /**
   * Top-level statement kinds of one module, in source order.
   *
   * @param module - Module whose `path` selects the statements.
   * @returns The kinds, or an empty list when the module has none recorded.
   */
  statementsOf(module: ModelModule): readonly StatementKind[];
}

/**
 * Host constructors used when copying query results into a claim's vm context.
 */
export interface QueryRealm {
  /** Constructors from the claim's vm context. */
  readonly Array: ArrayConstructor;
  readonly Object: ObjectConstructor;
}

/**
 * A query bound to one model, plus the subject-selection result of the run.
 */
export interface QueryRun {
  readonly query: Query;
  /** After the check returns: non-empty subject selection happened? */
  readonly inspectedSomething: () => boolean;
  /** If a subject selector returned empty without `allowEmpty`, the claim should fail with this message. */
  readonly selectionError: () => string | undefined;
}

/**
 * Message recorded when a subject selector matches nothing and `allowEmpty` is not set.
 */
export const SELECTION_EMPTY = "selection matched nothing";

function patternsOf(patterns: MatchPatterns): string[] {
  return typeof patterns === "string" ? [patterns] : [...patterns];
}

function matches(value: string, patterns: MatchPatterns): boolean {
  return picomatch(patternsOf(patterns), { windows: false })(value);
}

function keepImport(entry: ModelImport, options?: ImportOptions): boolean {
  const mode = options?.typeOnly ?? TYPE_ONLY.INCLUDE;
  if (mode === TYPE_ONLY.EXCLUDE) return !entry.typeOnly;
  if (mode === TYPE_ONLY.ONLY) return entry.typeOnly;
  return true;
}

function byImportOrder(a: ModelImport, b: ModelImport): number {
  return (
    comparePath(a.from, b.from) ||
    a.at.line - b.at.line ||
    comparePath(a.specifier, b.specifier) ||
    comparePath(a.kind, b.kind)
  );
}

function sameTarget(left: ImportTarget, right: ImportTarget): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === IMPORT_TARGET_KIND.MODULE && right.kind === IMPORT_TARGET_KIND.MODULE) {
    return left.path === right.path;
  }
  if (left.kind === IMPORT_TARGET_KIND.EXTERNAL && right.kind === IMPORT_TARGET_KIND.EXTERNAL) {
    return left.name === right.name;
  }
  return true;
}

function modulePaths(modules: readonly ModelModule[]): Set<string> {
  return new Set(modules.map((entry) => entry.path));
}

/**
 * Builds a query over one repository model.
 * Results are copied with `realm` constructors and then frozen.
 *
 * @param model - Repository model the query reads.
 * @param realm - Array and Object constructors from the claim's vm context.
 * @returns The query and the subject-selection flags for this run.
 */
export function createQuery(model: RepoModel, realm: QueryRealm): QueryRun {
  let inspected = false;
  let selectionErr: string | undefined;

  function copyValue(value: unknown): unknown {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      const out = new realm.Array();
      for (const item of value) out.push(copyValue(item));
      return out;
    }
    const out = new realm.Object() as Record<string, unknown>;
    for (const key of Object.keys(value)) {
      out[key] = copyValue((value as Record<string, unknown>)[key]);
    }
    return out;
  }

  function freezeList<T>(items: readonly T[]): readonly T[] {
    const out = new realm.Array();
    for (const item of items) out.push(copyValue(item));
    return deepFreeze(out) as readonly T[];
  }

  function noteSubject(empty: boolean, options?: SelectOptions): void {
    if (!empty) {
      inspected = true;
      return;
    }
    if (options?.allowEmpty) return;
    if (selectionErr === undefined) selectionErr = SELECTION_EMPTY;
  }

  function selectByPath<T extends { readonly path: string }>(
    items: readonly T[],
    globs: MatchPatterns,
    options?: SelectOptions,
  ): readonly T[] {
    const matched = items.filter((entry) => matches(entry.path, globs));
    matched.sort((a, b) => comparePath(a.path, b.path));
    noteSubject(matched.length === 0, options);
    return freezeList(matched);
  }

  function selectModules(globs: MatchPatterns, options?: SelectOptions): readonly ModelModule[] {
    return selectByPath(model.modules, globs, options);
  }

  function selectPackages(names: MatchPatterns, options?: SelectOptions): readonly ModelPackage[] {
    const matched = model.packages.filter((entry) => matches(entry.name, names));
    matched.sort((a, b) => comparePath(a.directory, b.directory) || comparePath(a.name, b.name));
    noteSubject(matched.length === 0, options);
    return freezeList(matched);
  }

  function selectConfigs(globs: MatchPatterns, options?: SelectOptions): readonly ModelConfig[] {
    return selectByPath(model.configs, globs, options);
  }

  function selectConfigValue(file: string, pointer: string, options?: SelectOptions): JsonValue | undefined {
    const config = model.configs.find((entry) => matches(entry.path, file));
    if (config === undefined) {
      noteSubject(true, options);
      return undefined;
    }
    const value = readPointer(config.raw, pointer);
    if (value === undefined) {
      noteSubject(true, options);
      return undefined;
    }
    noteSubject(false, options);
    return deepFreeze(copyValue(value)) as JsonValue;
  }

  function filterImportsFrom(modules: readonly ModelModule[], options?: ImportOptions): readonly ModelImport[] {
    const paths = modulePaths(modules);
    const matched = model.imports.filter((entry) => paths.has(entry.from) && keepImport(entry, options));
    matched.sort(byImportOrder);
    return freezeList(matched);
  }

  function filterImportersOf(target: ImportTarget, options?: ImportOptions): readonly ModelImport[] {
    const matched = model.imports.filter((entry) => sameTarget(entry.target, target) && keepImport(entry, options));
    matched.sort(byImportOrder);
    return freezeList(matched);
  }

  function filterCallsIn(modules: readonly ModelModule[], callees: MatchPatterns): readonly ModelCall[] {
    const paths = modulePaths(modules);
    const names = new Set(patternsOf(callees));
    const matched = model.calls.filter((entry) => paths.has(entry.module) && names.has(entry.callee));
    matched.sort(
      (a, b) => comparePath(a.module, b.module) || a.at.line - b.at.line || comparePath(a.callee, b.callee),
    );
    return freezeList(matched);
  }

  function filterExportsOf(modules: readonly ModelModule[]): readonly ModelExport[] {
    const paths = modulePaths(modules);
    const matched = model.exports.filter((entry) => paths.has(entry.module));
    matched.sort((a, b) => comparePath(a.module, b.module) || comparePath(a.name, b.name));
    return freezeList(matched);
  }

  function filterStatementsOf(module: ModelModule): readonly StatementKind[] {
    const kinds = model.statements.get(module.path) ?? [];
    return freezeList(kinds);
  }

  const query: Query = {
    modules: selectModules,
    packages: selectPackages,
    configs: selectConfigs,
    configValue: selectConfigValue,
    importsFrom: filterImportsFrom,
    importersOf: filterImportersOf,
    callsIn: filterCallsIn,
    exportsOf: filterExportsOf,
    statementsOf: filterStatementsOf,
  };

  return {
    query,
    inspectedSomething: () => inspected,
    selectionError: () => selectionErr,
  };
}
