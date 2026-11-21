import { isBuiltin } from "node:module";
import { join, posix } from "node:path";
import ts from "typescript";
import { compilerOptionsJson } from "./configs.js";
import { IMPORT_TARGET_KIND, type CompilerOptionsJson, type ImportTarget, type ModelConfig } from "./model.js";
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
    (moduleKind === ts.ModuleKind.Node16 && resolution === ts.ModuleResolutionKind.Node16)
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
  const governing = governingTsconfigPath(
    fromModule,
    configs.map((c) => c.path),
  );
  const governingConfig = governing === null ? undefined : configs.find((c) => c.path === governing);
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
