import { comparePath } from "./paths.js";

/**
 * A JSON value stored on a config or passed through a pointer.
 * Objects and arrays are readonly.
 */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/**
 * Where a recorded fact was found.
 */
export interface Evidence {
  /** Path relative to the project root. */
  readonly file: string;
  /** 1-based line in `file`. */
  readonly line: number;
}

/**
 * One TypeScript file in the model.
 */
export interface ModelModule {
  /** Path relative to the project root. */
  readonly path: string;
  /** Package name that encloses this file, or `null` when none does. */
  readonly package: string | null;
  readonly at: Evidence;
}

/**
 * One package derived from a `package.json`.
 */
export interface ModelPackage {
  readonly name: string;
  /** Directory of the `package.json` relative to the project root. Empty at the root. */
  readonly directory: string;
  /** `dependencies` entries whose values are strings. */
  readonly dependencies: { readonly [name: string]: string };
  /** `devDependencies` entries whose values are strings. */
  readonly devDependencies: { readonly [name: string]: string };
  /** `peerDependencies` entries whose values are strings. */
  readonly peerDependencies: { readonly [name: string]: string };
  readonly at: Evidence;
}

/**
 * Compiler options stored on a tsconfig, as plain JSON.
 */
export type CompilerOptionsJson = { readonly [key: string]: JsonValue };

/**
 * One discovered JSON config file.
 */
export interface ModelConfig {
  /** Path relative to the project root. */
  readonly path: string;
  /** Parsed JSON text of the file. */
  readonly raw: JsonValue;
  /** Present for a tsconfig, after `extends` has been followed. */
  readonly compilerOptions?: CompilerOptionsJson;
  readonly at: Evidence;
}

/**
 * How an import was written.
 * `static` is an import declaration, `dynamic` is `import()`, `require` is `require()` or `import = require()`, and `reexport` is `export … from`.
 */
export const IMPORT_KIND = {
  STATIC: "static",
  DYNAMIC: "dynamic",
  REQUIRE: "require",
  REEXPORT: "reexport",
} as const;

/**
 * How an import was written.
 */
export type ImportKind = (typeof IMPORT_KIND)[keyof typeof IMPORT_KIND];

/**
 * Where a specifier resolved.
 * `module` names a file in the model, `external` names a package or a `node:` builtin, and `unresolved` is anything left.
 */
export const IMPORT_TARGET_KIND = {
  MODULE: "module",
  EXTERNAL: "external",
  UNRESOLVED: "unresolved",
} as const;

/**
 * Where a specifier resolved.
 * `module` names a file in the model, `external` names a package or a `node:` builtin, and `unresolved` is anything left.
 */
export type ImportTarget =
  | { readonly kind: typeof IMPORT_TARGET_KIND.MODULE; readonly path: string }
  | { readonly kind: typeof IMPORT_TARGET_KIND.EXTERNAL; readonly name: string }
  | { readonly kind: typeof IMPORT_TARGET_KIND.UNRESOLVED };

/**
 * One import or re-export specifier recorded from a source file.
 */
export interface ModelImport {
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
export interface ModelCall {
  /** Module path that contains the call. */
  readonly module: string;
  /** Callee text, matched exactly by `callsIn`. */
  readonly callee: string;
  readonly at: Evidence;
}

/**
 * One exported name recorded from a source file.
 */
export interface ModelExport {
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
export const STATEMENT_KIND = {
  IMPORT: "import",
  REEXPORT: "reexport",
  EXPORT: "export",
  DECLARATION: "declaration",
  EXPRESSION: "expression",
  OTHER: "other",
} as const;

/**
 * Kind of one top-level statement, in source order.
 */
export type StatementKind = (typeof STATEMENT_KIND)[keyof typeof STATEMENT_KIND];

/**
 * The code graph after packages, modules, imports, and configs have been recorded.
 */
export interface RepoModel {
  readonly packages: readonly ModelPackage[];
  readonly modules: readonly ModelModule[];
  readonly configs: readonly ModelConfig[];
  readonly imports: readonly ModelImport[];
  readonly calls: readonly ModelCall[];
  readonly exports: readonly ModelExport[];
  /** Map module path to statement kinds in source order. */
  readonly statements: ReadonlyMap<string, readonly StatementKind[]>;
}

/**
 * Freezes a model value and every nested object, array, and map.
 *
 * @param value - The value to freeze.
 * @returns The same value, frozen.
 */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  if (value instanceof Map) {
    const frozen = new Map<unknown, unknown>();
    for (const [key, entry] of value) {
      frozen.set(key, deepFreeze(entry));
    }
    return Object.freeze(frozen) as T;
  }
  if (Array.isArray(value)) {
    const items = value as unknown[];
    for (let i = 0; i < items.length; i++) {
      items[i] = deepFreeze(items[i]);
    }
    return Object.freeze(value);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    record[key] = deepFreeze(record[key]);
  }
  return Object.freeze(value);
}

/**
 * Returns a copy of the model with every collection ordered by path.
 *
 * @param model - The model to order.
 * @returns A new model. Nested records are copied, not frozen.
 */
export function sortModel(model: RepoModel): RepoModel {
  const packages = [...model.packages].sort(
    (a, b) => comparePath(a.directory, b.directory) || comparePath(a.name, b.name),
  );
  const modules = [...model.modules].sort((a, b) => comparePath(a.path, b.path));
  const configs = [...model.configs].sort((a, b) => comparePath(a.path, b.path));
  const imports = [...model.imports].sort(
    (a, b) =>
      comparePath(a.from, b.from) ||
      a.at.line - b.at.line ||
      comparePath(a.specifier, b.specifier) ||
      comparePath(a.kind, b.kind),
  );
  const calls = [...model.calls].sort(
    (a, b) =>
      comparePath(a.module, b.module) ||
      a.at.line - b.at.line ||
      comparePath(a.callee, b.callee),
  );
  const exported = [...model.exports].sort(
    (a, b) => comparePath(a.module, b.module) || comparePath(a.name, b.name),
  );
  const statements = new Map<string, readonly StatementKind[]>();
  for (const key of [...model.statements.keys()].sort(comparePath)) {
    const kinds = model.statements.get(key);
    if (kinds === undefined) continue;
    statements.set(key, [...kinds]);
  }
  return {
    packages,
    modules,
    configs,
    imports,
    calls,
    exports: exported,
    statements,
  };
}
