import { isBuiltin } from "node:module";
import { join, posix } from "node:path";
import picomatch from "picomatch";
import ts from "typescript";
import { compilerOptionsJson } from "./configs.js";
import { IMPORT_TARGET_KIND, type CompilerOptionsJson, type ImportTarget, type JsonValue, type ModelConfig } from "./model.js";
import { relativePosix, toPosix } from "./paths.js";

export function governingTsconfigPath(
  modulePath: string,
  configPaths: readonly string[],
): string | null {
  const wanted = new Set(configPaths.filter((p) => posix.basename(p) === "tsconfig.json"));
  let dir = posix.dirname(toPosix(modulePath));
  for (;;) {
    const candidate = dir === "." || dir === "" ? "tsconfig.json" : `${dir}/tsconfig.json`;
    if (wanted.has(candidate)) return candidate;
    if (dir === "." || dir === "") return null;
    const parent = posix.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** File name TypeScript reads when a project reference names a directory. */
const TSCONFIG_JSON = "tsconfig.json";

/** Default `include` of a tsconfig that lists neither `files` nor `include`. */
const DEFAULT_INCLUDE: readonly string[] = ["**/*"];

/** Glob characters that mark an `include` or `exclude` entry as a pattern, not a directory. */
const GLOB_CHARS = /[*?[{]/;

function isObject(value: JsonValue | undefined): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringList(value: JsonValue | undefined): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

function configDirectory(configPath: string): string {
  const dir = posix.dirname(configPath);
  return dir === "." ? "" : dir;
}

function underDirectory(dir: string, rel: string): string {
  return posix.normalize(dir === "" ? rel : `${dir}/${rel}`).replace(/\/$/, "");
}

/**
 * Turns one tsconfig `include` or `exclude` entry into a glob over repository paths.
 * An entry with no glob characters and no file extension names a directory, as in TypeScript.
 */
function specGlob(dir: string, spec: string): string {
  const path = underDirectory(dir, spec);
  if (GLOB_CHARS.test(spec) || posix.extname(spec) !== "") return path;
  return `${path}/**`;
}

/**
 * Whether a tsconfig is solution-style: it lists project `references`, an empty `files`
 * array, and no `include`, so it compiles nothing itself.
 *
 * @param raw - The tsconfig's parsed JSON.
 * @returns `true` for a references-only tsconfig.
 */
export function isSolutionTsconfig(raw: JsonValue): boolean {
  if (!isObject(raw)) return false;
  const references = raw["references"];
  const files = stringList(raw["files"]);
  return (
    Array.isArray(references) &&
    references.length > 0 &&
    files !== undefined &&
    files.length === 0 &&
    raw["include"] === undefined
  );
}

/**
 * Whether a tsconfig's own `files`, `include`, and `exclude` cover a module.
 * Defaults follow TypeScript: with no `files` and no `include`, every file under the config directory is included.
 *
 * @param config - A tsconfig in the model.
 * @param modulePath - Module path relative to the repository root.
 * @returns `true` when the config would compile that module.
 */
export function tsconfigCoversModule(config: ModelConfig, modulePath: string): boolean {
  if (!isObject(config.raw)) return false;
  const dir = configDirectory(config.path);
  const files = stringList(config.raw["files"]) ?? [];
  if (files.some((file) => underDirectory(dir, file) === modulePath)) return true;
  const includeSpec = stringList(config.raw["include"]);
  const include = includeSpec ?? (config.raw["files"] === undefined ? [...DEFAULT_INCLUDE] : []);
  if (include.length === 0) return false;
  const included = picomatch(include.map((spec) => specGlob(dir, spec)), { dot: false });
  if (!included(modulePath)) return false;
  const exclude = stringList(config.raw["exclude"]) ?? [];
  if (exclude.length === 0) return true;
  return !picomatch(exclude.map((spec) => specGlob(dir, spec)))(modulePath);
}

function referencedConfigPaths(config: ModelConfig): string[] {
  if (!isObject(config.raw)) return [];
  const references = config.raw["references"];
  if (!Array.isArray(references)) return [];
  const dir = configDirectory(config.path);
  const paths: string[] = [];
  for (const reference of references) {
    if (!isObject(reference) || typeof reference["path"] !== "string") continue;
    const target = underDirectory(dir, reference["path"]);
    paths.push(posix.extname(target) === ".json" ? target : underDirectory(target, TSCONFIG_JSON));
  }
  return paths;
}

/**
 * Picks the tsconfig whose compiler options resolve a module's imports.
 * Starts from the governing `tsconfig.json`. When that config is solution-style, follows its
 * `references` in order, depth first, and returns the first referenced config in the model
 * that covers the module. When none does, the governing config itself is returned.
 *
 * @param modulePath - Module path relative to the repository root.
 * @param configs - Configs in the model.
 * @returns The effective config, or `undefined` when no `tsconfig.json` governs the module.
 */
export function effectiveTsconfig(
  modulePath: string,
  configs: readonly ModelConfig[],
): ModelConfig | undefined {
  const governing = governingTsconfigPath(
    modulePath,
    configs.map((c) => c.path),
  );
  if (governing === null) return undefined;
  const byPath = new Map(configs.map((c) => [c.path, c]));
  const governingConfig = byPath.get(governing);
  if (governingConfig === undefined) return undefined;

  const visited = new Set<string>();
  function owner(config: ModelConfig): ModelConfig | undefined {
    if (visited.has(config.path)) return undefined;
    visited.add(config.path);
    if (!isSolutionTsconfig(config.raw)) {
      return tsconfigCoversModule(config, modulePath) ? config : undefined;
    }
    for (const path of referencedConfigPaths(config)) {
      const referenced = byPath.get(path);
      if (referenced === undefined) continue;
      const found = owner(referenced);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  if (!isSolutionTsconfig(governingConfig.raw)) return governingConfig;
  return owner(governingConfig) ?? governingConfig;
}

function defaultCompilerOptions(root: string): CompilerOptionsJson {
  const parsed = ts.parseJsonConfigFileContent({}, ts.sys, root);
  return compilerOptionsJson(parsed.options);
}

function relUnderRoot(root: string, absPath: string): string {
  return relativePosix(root, absPath);
}

function createHost(
  root: string,
  modules: ReadonlySet<string>,
  configs: readonly ModelConfig[],
): ts.ModuleResolutionHost {
  const configByPath = new Map(configs.map((c) => [c.path, c]));

  function inModel(absPath: string): boolean {
    const rel = relUnderRoot(root, absPath);
    return modules.has(rel) || configByPath.has(rel);
  }

  function directoryInModel(absPath: string): boolean {
    const rel = relUnderRoot(root, absPath);
    const prefix = rel === "" || rel === "." ? "" : `${rel}/`;
    if (prefix === "") return modules.size > 0 || configs.length > 0;
    for (const path of modules) {
      if (path === rel || path.startsWith(prefix)) return true;
    }
    for (const cfg of configs) {
      if (cfg.path === rel || cfg.path.startsWith(prefix)) return true;
    }
    return false;
  }

  return {
    fileExists(fileName: string): boolean {
      if (inModel(fileName)) return true;
      return ts.sys.fileExists(fileName);
    },
    directoryExists(directoryName: string): boolean {
      if (inModel(directoryName) || directoryInModel(directoryName)) return true;
      return ts.sys.directoryExists?.(directoryName) ?? false;
    },
    readFile(fileName: string): string | undefined {
      const cfg = configByPath.get(relUnderRoot(root, fileName));
      if (cfg !== undefined) return JSON.stringify(cfg.raw);
      return ts.sys.readFile(fileName);
    },
    getCurrentDirectory: () => root,
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
  };
}

function isRelativeSpecifier(specifier: string): boolean {
  return specifier === "." || specifier === ".." || specifier.startsWith("./") || specifier.startsWith("../");
}

function packageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    const scope = parts[0] ?? "";
    const name = parts[1] ?? "";
    return name === "" ? scope : `${scope}/${name}`;
  }
  return specifier.split("/")[0] ?? specifier;
}

function builtinTarget(specifier: string): string | undefined {
  if (!isBuiltin(specifier)) return undefined;
  return specifier.startsWith("node:") ? specifier : `node:${specifier}`;
}

function mapsJsSpecifierToTs(options: CompilerOptionsJson): boolean {
  const moduleKind = options.module;
  const resolution = options.moduleResolution;
  return (
    (moduleKind === ts.ModuleKind.NodeNext && resolution === ts.ModuleResolutionKind.NodeNext) ||
    (moduleKind === ts.ModuleKind.Node16 && resolution === ts.ModuleResolutionKind.Node16) ||
    resolution === ts.ModuleResolutionKind.Bundler
  );
}

function acceptResolvedModule(
  specifier: string,
  path: string,
  options: CompilerOptionsJson,
): boolean {
  if (!specifier.endsWith(".js")) return true;
  if (path.endsWith(".d.ts")) return true;
  if (!path.endsWith(".ts") && !path.endsWith(".tsx")) return true;
  return mapsJsSpecifierToTs(options);
}

export function resolveImportTarget(args: {
  readonly root: string;
  readonly fromModule: string;
  readonly specifier: string;
  readonly modules: ReadonlySet<string>;
  readonly configs: readonly ModelConfig[];
}): ImportTarget {
  const { root, fromModule, specifier, modules, configs } = args;
  const governingConfig = effectiveTsconfig(fromModule, configs);
  const compilerOptions = governingConfig?.compilerOptions ?? defaultCompilerOptions(root);
  const host = createHost(root, modules, configs);
  const resolved = ts.resolveModuleName(
    specifier,
    join(root, fromModule),
    compilerOptions as ts.CompilerOptions,
    host,
  );
  const resolvedFile = resolved.resolvedModule?.resolvedFileName;
  if (resolvedFile !== undefined) {
    const path = relUnderRoot(root, resolvedFile);
    if (modules.has(path) && acceptResolvedModule(specifier, path, compilerOptions)) {
      return { kind: IMPORT_TARGET_KIND.MODULE, path };
    }
  }
  const builtin = builtinTarget(specifier);
  if (builtin !== undefined) return { kind: IMPORT_TARGET_KIND.EXTERNAL, name: builtin };
  if (!isRelativeSpecifier(specifier) && !specifier.startsWith("/")) {
    return { kind: IMPORT_TARGET_KIND.EXTERNAL, name: packageName(specifier) };
  }
  return { kind: IMPORT_TARGET_KIND.UNRESOLVED };
}
