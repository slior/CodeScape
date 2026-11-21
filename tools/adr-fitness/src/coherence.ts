import {
  compilerOptionsFromRaw,
  isTsconfigPath,
  packageNameError,
  packagesFromConfigs,
} from "./configs.js";
import {
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  STATEMENT_KIND,
  type CompilerOptionsJson,
  type ModelConfig,
  type ModelPackage,
  type RepoModel,
} from "./model.js";
import { comparePath } from "./paths.js";

function sortPackages(packages: readonly ModelPackage[]): ModelPackage[] {
  return [...packages].sort(
    (a, b) => comparePath(a.directory, b.directory) || comparePath(a.name, b.name),
  );
}

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => jsonEqual(value, b[i]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    return keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]));
  }
  return false;
}

function compilerOptionsError(configs: readonly ModelConfig[], root?: string): string | null {
  for (const config of configs) {
    if (!isTsconfigPath(config.path)) continue;
    let converted: CompilerOptionsJson | undefined;
    try {
      // An omitted root keeps the no-disk extends lookup.
      converted = compilerOptionsFromRaw(root ?? "", config, configs);
    } catch {
      return `${config.path}: compilerOptions mismatch`;
    }
    if (converted === undefined || !jsonEqual(config.compilerOptions, converted)) {
      return `${config.path}: compilerOptions mismatch`;
    }
  }
  return null;
}

function missingModuleError(model: RepoModel): string | null {
  const modulePaths = new Set(model.modules.map((module) => module.path));
  const missingModule = (path: string): string => `${path} is not a module`;
  for (const entry of model.imports) {
    if (!modulePaths.has(entry.from)) return missingModule(entry.from);
  }
  for (const entry of model.calls) {
    if (!modulePaths.has(entry.module)) return missingModule(entry.module);
  }
  for (const entry of model.exports) {
    if (!modulePaths.has(entry.module)) return missingModule(entry.module);
  }
  for (const path of model.statements.keys()) {
    if (!modulePaths.has(path)) return missingModule(path);
  }

  for (const entry of model.imports) {
    if (entry.target.kind === IMPORT_TARGET_KIND.MODULE && !modulePaths.has(entry.target.path)) {
      return `${entry.target.path} is not a module`;
    }
  }
  return null;
}

function moduleConsistencyError(model: RepoModel): string | null {
  const packageNames = new Set(model.packages.map((pkg) => pkg.name));
  for (const module of model.modules) {
    if (module.package !== null && !packageNames.has(module.package)) {
      return `${module.path}: package ${JSON.stringify(module.package)} does not exist`;
    }
  }

  for (const module of model.modules) {
    const kinds = model.statements.get(module.path) ?? [];
    const importStatements = kinds.filter((kind) => kind === STATEMENT_KIND.IMPORT).length;
    const reexportStatements = kinds.filter((kind) => kind === STATEMENT_KIND.REEXPORT).length;
    const fromHere = model.imports.filter((entry) => entry.from === module.path);
    const staticImports = fromHere.filter((entry) => entry.kind === IMPORT_KIND.STATIC).length;
    const reexportImports = fromHere.filter((entry) => entry.kind === IMPORT_KIND.REEXPORT).length;
    if (importStatements !== staticImports || reexportStatements !== reexportImports) {
      return `${module.path}: import/reexport statement counts do not match imports`;
    }
  }
  return null;
}

/**
 * Returns null if the model could be produced by real code.
 * Otherwise a human-readable error (used as entry/coherence errors).
 *
 * `root` is the project directory. Rule 2 uses it to read an `extends` file
 * that is not itself a config in the model.
 */
export function assertModelCoherence(model: RepoModel, root?: string): string | null {
  for (const config of model.configs) {
    const nameError = packageNameError(config);
    if (nameError !== undefined) return nameError;
  }

  const derived = sortPackages(packagesFromConfigs(model.configs));
  if (!jsonEqual(derived, sortPackages(model.packages))) {
    return "packages do not match package.json configs";
  }

  const optionsError = compilerOptionsError(model.configs, root);
  if (optionsError !== null) return optionsError;

  const moduleError = missingModuleError(model);
  if (moduleError !== null) return moduleError;

  const consistencyError = moduleConsistencyError(model);
  if (consistencyError !== null) return consistencyError;

  for (const entry of model.exports) {
    if (entry.from === null) continue;
    const match = model.imports.some(
      (imp) =>
        imp.from === entry.module && imp.kind === IMPORT_KIND.REEXPORT && imp.specifier === entry.from,
    );
    if (!match) {
      return `${entry.module}: export ${entry.name} from ${JSON.stringify(entry.from)} has no matching reexport import`;
    }
  }

  return null;
}
