import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertModelCoherence } from "./coherence.js";
import { parseConfigFiles } from "./configs.js";
import { discoverPaths } from "./discover.js";
import {
  deepFreeze,
  sortModel,
  type ModelCall,
  type ModelConfig,
  type ModelExport,
  type ModelImport,
  type ModelModule,
  type ModelPackage,
  type RepoModel,
} from "./model.js";
import { ERROR_FIELD, parseModuleText, type ParsedModuleFacts } from "./parse-module.js";
import { relativePosix } from "./paths.js";
import { resolveImportTarget } from "./resolve.js";
import type { ProjectConfig } from "./types.js";

/**
 * Reports when a repository model could not have been produced from real sources and configs.
 */
export { assertModelCoherence } from "./coherence.js";

/** Evidence for a module points at the file. The recorded line is always 1. */
const MODULE_LINE = 1;

type ParsedSource = { readonly rel: string; readonly facts: ParsedModuleFacts };

type StatementsByModule = Map<string, ParsedModuleFacts["statements"]>;

type ResolvedModuleFacts = {
  imports: ModelImport[];
  calls: ModelCall[];
  exports: ModelExport[];
  statements: StatementsByModule;
};

type ModelBuildFailure = { ok: false; [ERROR_FIELD]: string };

type ReadModuleFactsResult = { ok: true; factsByPath: ParsedSource[] } | ModelBuildFailure;

type BuildModelResult = { ok: true; model: RepoModel } | ModelBuildFailure;

/**
 * Names the package whose directory is the longest ancestor of a module path.
 * A package with an empty directory encloses every module.
 *
 * @param modulePath - Path relative to the project root.
 * @param packages - Packages taken from discovered `package.json` files.
 * @returns The package name, or `null` when no directory contains the module.
 */
export function enclosingPackageName(
  modulePath: string,
  packages: readonly ModelPackage[],
): string | null {
  let best: ModelPackage | undefined;
  for (const pkg of packages) {
    const ancestor =
      pkg.directory === "" ||
      modulePath === pkg.directory ||
      modulePath.startsWith(`${pkg.directory}/`);
    if (!ancestor) continue;
    if (best === undefined || pkg.directory.length > best.directory.length) {
      best = pkg;
    }
  }
  return best === undefined ? null : best.name;
}

function parseError(relativePath: string, message: string): string {
  const prefix = `${relativePath}: `;
  return message.startsWith(prefix) ? message : `${prefix}${message}`;
}

function sourceRelativePaths(
  root: string,
  sources: readonly string[],
  sourceOrder: readonly string[] | undefined,
): string[] {
  if (sourceOrder !== undefined) return [...sourceOrder];
  return sources.map((abs) => relativePosix(root, abs));
}

function readModuleFacts(
  root: string,
  sourceRels: readonly string[],
): ReadModuleFactsResult {
  const factsByPath: ParsedSource[] = [];
  for (const rel of sourceRels) {
    let text: string;
    try {
      text = readFileSync(join(root, rel), "utf8");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { ok: false, [ERROR_FIELD]: parseError(rel, message) };
    }
    const facts = parseModuleText(rel, text);
    if (ERROR_FIELD in facts) {
      return { ok: false, [ERROR_FIELD]: parseError(rel, facts[ERROR_FIELD]) };
    }
    factsByPath.push({ rel, facts });
  }
  return { ok: true, factsByPath };
}

function moduleRecords(
  factsByPath: readonly ParsedSource[],
  packages: readonly ModelPackage[],
): ModelModule[] {
  return factsByPath.map(({ rel }) => ({
    path: rel,
    package: enclosingPackageName(rel, packages),
    at: { file: rel, line: MODULE_LINE },
  }));
}

function collectResolvedFacts(
  root: string,
  factsByPath: readonly ParsedSource[],
  moduleSet: ReadonlySet<string>,
  configs: readonly ModelConfig[],
): ResolvedModuleFacts {
  const imports: ModelImport[] = [];
  const calls: ModelCall[] = [];
  const exports: ModelExport[] = [];
  const statements: StatementsByModule = new Map();
  for (const { rel, facts } of factsByPath) {
    for (const fact of facts.imports) {
      imports.push({
        ...fact,
        target: resolveImportTarget({
          root,
          fromModule: rel,
          specifier: fact.specifier,
          modules: moduleSet,
          configs,
        }),
      });
    }
    calls.push(...facts.calls);
    exports.push(...facts.exports);
    statements.set(rel, facts.statements);
  }
  return { imports, calls, exports, statements };
}

/**
 * Discovers sources and configs, parses them, and returns a frozen repository model.
 *
 * @param cfg - Project root, globs, and directories.
 * @param options - When `sourceOrder` is set, those relative paths are parsed instead of the discovered source list.
 * @returns The sorted model, or an error from a read, a parse, or a coherence failure.
 */
export function buildModel(
  cfg: ProjectConfig,
  options?: { readonly sourceOrder?: readonly string[] },
): BuildModelResult {
  const discovered = discoverPaths(cfg);
  const parsedConfigs = parseConfigFiles(cfg.root, discovered.configs);
  const configError = parsedConfigs[ERROR_FIELD];
  if (configError !== undefined) {
    return { ok: false, [ERROR_FIELD]: configError };
  }
  const { configs, packages } = parsedConfigs;
  const sourceRels = sourceRelativePaths(cfg.root, discovered.sources, options?.sourceOrder);
  const read = readModuleFacts(cfg.root, sourceRels);
  if (!read.ok) return read;

  const moduleSet = new Set(read.factsByPath.map((entry) => entry.rel));
  const modules = moduleRecords(read.factsByPath, packages);
  const collected = collectResolvedFacts(cfg.root, read.factsByPath, moduleSet, configs);
  const model = deepFreeze(
    sortModel({
      packages,
      modules,
      configs,
      imports: collected.imports,
      calls: collected.calls,
      exports: collected.exports,
      statements: collected.statements,
    }),
  );
  const coherence = assertModelCoherence(model, cfg.root);
  if (coherence !== null) {
    return { ok: false, [ERROR_FIELD]: coherence };
  }
  return { ok: true, model };
}
