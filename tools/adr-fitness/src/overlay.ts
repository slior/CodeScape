import picomatch from "picomatch";
import { enclosingPackageName } from "./build-model.js";
import { assertModelCoherence } from "./coherence.js";
import { compilerOptionsFromRaw, isTsconfigPath, packagesFromConfigs } from "./configs.js";
import {
  DECLARED_CHANGES_KIND,
  DEP_SECTION,
  DEP_SECTIONS,
  type DeclaredChanges,
  type DepSection,
} from "./declared-changes.js";
import { readPointer, removePointer, setPointer } from "./json-pointer.js";
import {
  deepFreeze,
  IMPORT_KIND,
  IMPORT_TARGET_KIND,
  sortModel,
  type Evidence,
  type ImportKind,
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
import { resolveImportTarget } from "./resolve.js";
import type { ProjectConfig } from "./types.js";

export type OverlayError =
  | { readonly kind: "entry"; readonly message: string }
  | { readonly kind: "coherence"; readonly message: string };

export type OverlayResult = {
  readonly model: RepoModel;
  readonly errors: readonly OverlayError[];
};

interface WorkingModel {
  packages: ModelPackage[];
  modules: ModelModule[];
  configs: ModelConfig[];
  imports: ModelImport[];
  calls: ModelCall[];
  exports: ModelExport[];
  statements: Map<string, readonly StatementKind[]>;
}

type ImportPattern = {
  from: string;
  specifier: string;
  kind?: ImportKind;
  typeOnly?: boolean;
};

type PackageDependencyAdd = NonNullable<DeclaredChanges["addPackageDependencies"]>[number];
type ConfigSet = NonNullable<DeclaredChanges["setConfig"]>[number];

interface PointerWrite {
  readonly file: string;
  readonly pointer: string;
  readonly label: string;
  readonly apply: () => void;
}

/**
 * Apply declared changes, then recompute packages, import targets, and coherence.
 * A `none` block returns a deep-frozen clone and no errors.
 * Every other result is a deep-frozen model. Entry and coherence failures stay
 * in `errors` and the model is still returned.
 */
export function applyDeclaredChanges(
  cfg: ProjectConfig,
  base: RepoModel,
  changes: DeclaredChanges,
  planRelPath: string,
): OverlayResult {
  if (changes.kind === DECLARED_CHANGES_KIND.NONE) {
    return { model: deepFreeze(cloneModel(base)), errors: [] };
  }

  const working = cloneModel(base);
  const errors: OverlayError[] = [];
  applyRemovals(base, working, changes, errors);
  applyAdditions(working, changes, { file: planRelPath, line: changes.blockLine }, errors);
  const model = recompute(cfg, base, working, changes, planRelPath, errors);
  return { model, errors };
}

function recompute(
  cfg: ProjectConfig,
  base: RepoModel,
  working: WorkingModel,
  changes: DeclaredChanges,
  planRelPath: string,
  errors: OverlayError[],
): RepoModel {
  const packages = packagesFromConfigs(working.configs);
  working.packages = packages;
  working.modules = working.modules.map((mod) => ({
    ...mod,
    package: enclosingPackageName(mod.path, packages),
  }));
  for (const entry of changes.addModules ?? []) {
    const derived = enclosingPackageName(entry.path, packages);
    if (entry.package !== undefined && entry.package !== derived) {
      errors.push(entryError(
        `addModules package ${JSON.stringify(entry.package)} does not match ${JSON.stringify(derived)} for ${entry.path}`,
      ));
    }
  }

  working.configs = working.configs.map((config) => refreshCompilerOptions(cfg.root, config, working.configs));

  const moduleSet = new Set(working.modules.map((mod) => mod.path));
  working.imports = working.imports.map((fact) => ({
    ...fact,
    target: resolveImportTarget({
      root: cfg.root,
      fromModule: fact.from,
      specifier: fact.specifier,
      modules: moduleSet,
      configs: working.configs,
    }),
  }));

  checkRemovedModuleImports(base, working, changes, errors);
  checkAddedExports(working, changes, errors);
  checkRemovedReexports(base, working, changes, errors);
  checkAddedPackages(cfg, base, changes, errors);

  const sorted = sortModel(working);
  const model: RepoModel = {
    packages: sorted.packages,
    modules: sorted.modules,
    configs: sorted.configs,
    exports: sorted.exports,
    statements: sorted.statements,
    imports: [...sorted.imports].sort((a, b) => compareImports(a, b, planRelPath)),
    calls: [...sorted.calls].sort((a, b) => compareCalls(a, b, planRelPath)),
  };
  const frozen = deepFreeze(model);
  const coherence = assertModelCoherence(frozen, cfg.root);
  if (coherence !== null) {
    errors.push({ kind: "coherence", message: coherence });
  }
  return frozen;
}

function refreshCompilerOptions(
  root: string,
  config: ModelConfig,
  configs: readonly ModelConfig[],
): ModelConfig {
  if (!isTsconfigPath(config.path)) return config;
  try {
    const compilerOptions = compilerOptionsFromRaw(root, config, configs);
    if (compilerOptions === undefined) {
      return { path: config.path, raw: config.raw, at: config.at };
    }
    return { path: config.path, raw: config.raw, compilerOptions, at: config.at };
  } catch {
    return { path: config.path, raw: config.raw, at: config.at };
  }
}

function sameImport(a: ModelImport, b: ModelImport): boolean {
  return a.from === b.from
    && a.specifier === b.specifier
    && a.kind === b.kind
    && a.typeOnly === b.typeOnly
    && a.at.file === b.at.file
    && a.at.line === b.at.line;
}

function checkRemovedModuleImports(
  base: RepoModel,
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  const removed = new Set<string>();
  for (const entry of changes.removeModules ?? []) {
    if (base.modules.some((mod) => mod.path === entry.path)) removed.add(entry.path);
  }
  for (const fact of base.imports) {
    if (fact.target.kind !== IMPORT_TARGET_KIND.MODULE || !removed.has(fact.target.path)) continue;
    if (removed.has(fact.from)) continue;
    if (!working.imports.some((item) => sameImport(item, fact))) continue;
    errors.push(entryError(
      `removeModules left import of ${fact.target.path} from ${fact.from} ${fact.specifier}`,
    ));
  }
}

function checkAddedExports(
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  for (const entry of changes.addExports ?? []) {
    if (entry.from === undefined) continue;
    const match = working.imports.some((fact) =>
      fact.from === entry.module && fact.kind === IMPORT_KIND.REEXPORT && fact.specifier === entry.from,
    );
    if (match) continue;
    errors.push(entryError(
      `addExports missing reexport import: ${entry.module} ${entry.name} from ${JSON.stringify(entry.from)}`,
    ));
  }
}

function checkRemovedReexports(
  base: RepoModel,
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  for (const entry of changes.removeImports ?? []) {
    const removed = base.imports.filter((fact) =>
      fact.kind === IMPORT_KIND.REEXPORT
      && importMatches(fact, entry)
      && !working.imports.some((item) => sameImport(item, fact)),
    );
    if (removed.length === 0) continue;
    const specifiers = new Set(removed.map((fact) => fact.specifier));
    const leftover = working.exports.filter((fact) =>
      fact.module === entry.from && fact.from !== null && specifiers.has(fact.from),
    );
    for (const fact of leftover) {
      errors.push(entryError(
        `removeImports left sourced exports: ${fact.module} ${fact.name} from ${JSON.stringify(fact.from)}`,
      ));
    }
  }
}

function checkAddedPackages(
  cfg: ProjectConfig,
  base: RepoModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  const matches = picomatch([...cfg.configFiles], { windows: false });
  for (const entry of changes.addPackages ?? []) {
    const path = packageConfigPath(entry.directory);
    if (base.configs.some((config) => config.path === path)) {
      errors.push(entryError(`addPackages config already present: ${path}`));
    }
    if (!matches(path)) {
      errors.push(entryError(`addPackages path does not match configFiles: ${path}`));
    }
  }
}

function overlayFact(at: Evidence, planRelPath: string): boolean {
  return at.file === planRelPath;
}

function compareImports(a: ModelImport, b: ModelImport, planRelPath: string): number {
  const from = comparePath(a.from, b.from);
  if (from !== 0) return from;
  const aOverlay = overlayFact(a.at, planRelPath);
  const bOverlay = overlayFact(b.at, planRelPath);
  if (aOverlay !== bOverlay) return aOverlay ? 1 : -1;
  if (!aOverlay) {
    const line = a.at.line - b.at.line;
    if (line !== 0) return line;
  }
  return comparePath(a.specifier, b.specifier) || comparePath(a.kind, b.kind);
}

function compareCalls(a: ModelCall, b: ModelCall, planRelPath: string): number {
  const moduleOrder = comparePath(a.module, b.module);
  if (moduleOrder !== 0) return moduleOrder;
  const aOverlay = overlayFact(a.at, planRelPath);
  const bOverlay = overlayFact(b.at, planRelPath);
  if (aOverlay !== bOverlay) return aOverlay ? 1 : -1;
  if (!aOverlay) {
    const line = a.at.line - b.at.line;
    if (line !== 0) return line;
  }
  return comparePath(a.callee, b.callee);
}

function entryError(message: string): OverlayError {
  return { kind: "entry", message };
}

function cloneModel(base: RepoModel): WorkingModel {
  const statements = new Map<string, readonly StatementKind[]>();
  for (const [path, kinds] of base.statements) {
    statements.set(path, structuredClone(kinds));
  }
  return {
    packages: structuredClone(base.packages) as ModelPackage[],
    modules: structuredClone(base.modules) as ModelModule[],
    configs: structuredClone(base.configs) as ModelConfig[],
    imports: structuredClone(base.imports) as ModelImport[],
    calls: structuredClone(base.calls) as ModelCall[],
    exports: structuredClone(base.exports) as ModelExport[],
    statements,
  };
}

function packageConfigPath(directory: string): string {
  return directory === "" ? "package.json" : `${directory}/package.json`;
}

function replaceConfig(working: WorkingModel, path: string, raw: JsonValue): void {
  working.configs = working.configs.map((config) => {
    if (config.path !== path) return config;
    if (config.compilerOptions === undefined) {
      return { path: config.path, raw, at: config.at };
    }
    return {
      path: config.path,
      raw,
      compilerOptions: config.compilerOptions,
      at: config.at,
    };
  });
}

function pointerPresent(raw: JsonValue, pointer: string): boolean {
  try {
    return readPointer(raw, pointer) !== undefined;
  } catch {
    return false;
  }
}

function applyRemovals(
  base: RepoModel,
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  const removedModules = new Set<string>();
  for (const entry of changes.removeModules ?? []) {
    if (!base.modules.some((mod) => mod.path === entry.path)) {
      errors.push(entryError(`removeModules matched nothing: ${entry.path}`));
      continue;
    }
    removedModules.add(entry.path);
  }
  if (removedModules.size > 0) {
    working.modules = working.modules.filter((mod) => !removedModules.has(mod.path));
    working.imports = working.imports.filter((fact) => !removedModules.has(fact.from));
    working.calls = working.calls.filter((fact) => !removedModules.has(fact.module));
    working.exports = working.exports.filter((fact) => !removedModules.has(fact.module));
    for (const path of removedModules) working.statements.delete(path);
  }

  for (const entry of changes.removePackages ?? []) {
    const matched = base.packages.filter((pkg) => pkg.name === entry.name);
    if (matched.length === 0) {
      errors.push(entryError(`removePackages matched nothing: ${entry.name}`));
      continue;
    }
    const configPaths = new Set(matched.map((pkg) => packageConfigPath(pkg.directory)));
    working.packages = working.packages.filter(
      (pkg) => !matched.some((item) => item.name === pkg.name && item.directory === pkg.directory),
    );
    working.configs = working.configs.filter((config) => !configPaths.has(config.path));
    const leftover = working.modules
      .filter((mod) => mod.package === entry.name)
      .map((mod) => mod.path);
    if (leftover.length > 0) {
      errors.push(entryError(`removePackages left modules in ${entry.name}: ${leftover.join(", ")}`));
    }
  }

  for (const entry of changes.removeImports ?? []) {
    if (!base.imports.some((fact) => importMatches(fact, entry))) {
      errors.push(entryError(`removeImports matched nothing: ${describeImport(entry)}`));
      continue;
    }
    working.imports = working.imports.filter((fact) => !importMatches(fact, entry));
  }

  for (const entry of changes.removeCalls ?? []) {
    const matches = (fact: ModelCall): boolean =>
      fact.module === entry.module && fact.callee === entry.callee;
    if (!base.calls.some(matches)) {
      errors.push(entryError(`removeCalls matched nothing: ${entry.module} ${entry.callee}`));
      continue;
    }
    working.calls = working.calls.filter((fact) => !matches(fact));
  }

  for (const entry of changes.removeExports ?? []) {
    const matches = (fact: ModelExport): boolean =>
      fact.module === entry.module && fact.name === entry.name;
    if (!base.exports.some(matches)) {
      errors.push(entryError(`removeExports matched nothing: ${entry.module} ${entry.name}`));
      continue;
    }
    working.exports = working.exports.filter((fact) => !matches(fact));
  }

  for (const entry of changes.removePackageDependencies ?? []) {
    const sections: readonly DepSection[] = entry.type === undefined ? DEP_SECTIONS : [entry.type];
    const matched = base.packages.filter(
      (pkg) => pkg.name === entry.package
        && sections.some((type) => hasDependency(pkg, type, entry.dependency)),
    );
    if (matched.length === 0) {
      const type = entry.type ?? DEP_SECTION.DEPENDENCIES;
      errors.push(entryError(
        `removePackageDependencies matched nothing: ${entry.package} ${type} ${entry.dependency}`,
      ));
      continue;
    }
    for (const pkg of matched) {
      for (const type of sections) {
        if (!hasDependency(pkg, type, entry.dependency)) continue;
        removePackageDependency(working, pkg.name, pkg.directory, type, entry.dependency, errors);
      }
    }
  }

  for (const entry of changes.removeConfig ?? []) {
    const config = base.configs.find((item) => item.path === entry.file);
    if (config === undefined || !pointerPresent(config.raw, entry.path)) {
      errors.push(entryError(`removeConfig matched nothing: ${entry.file} ${entry.path}`));
      continue;
    }
    const current = working.configs.find((item) => item.path === entry.file);
    if (current === undefined || !pointerPresent(current.raw, entry.path)) continue;
    const removed = removePointer(current.raw, entry.path);
    if (!removed.ok) {
      errors.push(entryError(`removeConfig ${removed.error}: ${entry.file} ${entry.path}`));
      continue;
    }
    replaceConfig(working, entry.file, removed.doc);
  }
}

function applyAdditions(
  working: WorkingModel,
  changes: DeclaredChanges,
  evidence: Evidence,
  errors: OverlayError[],
): void {
  for (const entry of changes.addPackages ?? []) {
    working.configs.push({
      path: packageConfigPath(entry.directory),
      raw: { name: entry.name },
      at: evidence,
    });
  }

  const stated = new Set((changes.setTopLevelStatements ?? []).map((entry) => entry.module));
  for (const entry of changes.addModules ?? []) {
    if (!stated.has(entry.path)) {
      errors.push(entryError(`addModules missing setTopLevelStatements: ${entry.path}`));
      continue;
    }
    working.modules.push({
      path: entry.path,
      package: entry.package ?? null,
      at: evidence,
    });
  }

  for (const entry of changes.addImports ?? []) {
    const kind = entry.kind ?? IMPORT_KIND.STATIC;
    const typeOnly = entry.typeOnly ?? false;
    if (typeOnly && (kind === IMPORT_KIND.DYNAMIC || kind === IMPORT_KIND.REQUIRE)) {
      errors.push(entryError(
        `addImports typeOnly is incompatible with ${kind}: ${entry.from} ${entry.specifier}`,
      ));
      continue;
    }
    working.imports.push({
      from: entry.from,
      specifier: entry.specifier,
      target: { kind: IMPORT_TARGET_KIND.UNRESOLVED },
      kind,
      typeOnly,
      at: evidence,
    });
  }

  for (const entry of changes.addCalls ?? []) {
    working.calls.push({ module: entry.module, callee: entry.callee, at: evidence });
  }

  for (const entry of changes.addExports ?? []) {
    working.exports.push({
      module: entry.module,
      name: entry.name,
      from: entry.from ?? null,
      at: evidence,
    });
  }

  for (const entry of changes.setTopLevelStatements ?? []) {
    working.statements.set(entry.module, [...entry.kinds]);
  }

  applyPointerWrites(working, changes, errors);
}

function applyPointerWrites(
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): void {
  const writes = collectPointerWrites(working, changes, errors);
  const conflicting = new Set<number>();
  for (let i = 0; i < writes.length; i += 1) {
    for (let j = i + 1; j < writes.length; j += 1) {
      const left = writes[i];
      const right = writes[j];
      if (left === undefined || right === undefined) continue;
      if (left.file === right.file && pointersOverlap(left.pointer, right.pointer)) {
        conflicting.add(i);
        conflicting.add(j);
      }
    }
  }
  for (let i = 0; i < writes.length; i += 1) {
    const write = writes[i];
    if (write === undefined) continue;
    if (conflicting.has(i)) {
      errors.push(entryError(`pointer conflict: ${write.label}`));
      continue;
    }
    write.apply();
  }
}

function collectPointerWrites(
  working: WorkingModel,
  changes: DeclaredChanges,
  errors: OverlayError[],
): PointerWrite[] {
  const writes: PointerWrite[] = [];
  for (const entry of changes.setConfig ?? []) {
    writes.push({
      file: entry.file,
      pointer: entry.path,
      label: `setConfig ${entry.file} ${entry.path}`,
      apply: () => {
        applySetConfig(working, entry, errors);
      },
    });
  }
  for (const entry of changes.addPackageDependencies ?? []) {
    const type = entry.type ?? DEP_SECTION.DEPENDENCIES;
    const packages = working.packages.filter((pkg) => pkg.name === entry.package);
    if (packages.length === 0) {
      errors.push(entryError(`addPackageDependencies unknown package: ${entry.package}`));
      continue;
    }
    for (const pkg of packages) {
      writes.push({
        file: packageConfigPath(pkg.directory),
        pointer: memberPointer(type, entry.dependency),
        label: `addPackageDependencies ${entry.package} ${type} ${entry.dependency}`,
        apply: () => {
          writePackageDependency(working, pkg.name, pkg.directory, entry, errors);
        },
      });
    }
  }
  return writes;
}

function applySetConfig(working: WorkingModel, entry: ConfigSet, errors: OverlayError[]): void {
  const config = working.configs.find((item) => item.path === entry.file);
  if (config === undefined) {
    errors.push(entryError(`setConfig unknown file: ${entry.file} ${entry.path}`));
    return;
  }
  const written = setPointer(config.raw, entry.path, entry.value as JsonValue);
  if (!written.ok) {
    errors.push(entryError(`setConfig ${written.error}: ${entry.file} ${entry.path}`));
    return;
  }
  replaceConfig(working, entry.file, written.doc);
}

function writePackageDependency(
  working: WorkingModel,
  name: string,
  directory: string,
  entry: PackageDependencyAdd,
  errors: OverlayError[],
): void {
  const type = entry.type ?? DEP_SECTION.DEPENDENCIES;
  const file = packageConfigPath(directory);
  const config = working.configs.find((item) => item.path === file);
  if (config === undefined) {
    errors.push(entryError(`addPackageDependencies missing config: ${file}`));
    return;
  }

  let raw = config.raw;
  const sectionPointer = `/${type}`;
  if (readPointer(raw, sectionPointer) === undefined) {
    const created = setPointer(raw, sectionPointer, {});
    if (!created.ok) {
      errors.push(entryError(
        `addPackageDependencies ${created.error}: ${entry.package} ${entry.dependency}`,
      ));
      return;
    }
    raw = created.doc;
  }

  const written = setPointer(raw, memberPointer(type, entry.dependency), entry.version);
  if (!written.ok) {
    errors.push(entryError(
      `addPackageDependencies ${written.error}: ${entry.package} ${entry.dependency}`,
    ));
    return;
  }
  replaceConfig(working, file, written.doc);
  working.packages = working.packages.map((pkg) =>
    pkg.name === name && pkg.directory === directory
      ? withDependency(pkg, type, entry.dependency, entry.version)
      : pkg,
  );
}

function removePackageDependency(
  working: WorkingModel,
  name: string,
  directory: string,
  type: DepSection,
  dependency: string,
  errors: OverlayError[],
): void {
  working.packages = working.packages.map((pkg) => {
    if (pkg.name !== name || pkg.directory !== directory) return pkg;
    if (!hasDependency(pkg, type, dependency)) return pkg;
    return withoutDependency(pkg, type, dependency);
  });

  const file = packageConfigPath(directory);
  const pointer = memberPointer(type, dependency);
  const config = working.configs.find((item) => item.path === file);
  if (config === undefined || !pointerPresent(config.raw, pointer)) return;
  const removed = removePointer(config.raw, pointer);
  if (!removed.ok) {
    errors.push(entryError(`removePackageDependencies ${removed.error}: ${name} ${dependency}`));
    return;
  }
  replaceConfig(working, file, removed.doc);
}

function importMatches(fact: ModelImport, pattern: ImportPattern): boolean {
  if (fact.from !== pattern.from || fact.specifier !== pattern.specifier) return false;
  if (pattern.kind !== undefined && fact.kind !== pattern.kind) return false;
  if (pattern.typeOnly !== undefined && fact.typeOnly !== pattern.typeOnly) return false;
  return true;
}

function describeImport(pattern: ImportPattern): string {
  const parts = [pattern.from, pattern.specifier];
  if (pattern.kind !== undefined) parts.push(pattern.kind);
  if (pattern.typeOnly === true) parts.push("typeOnly");
  if (pattern.typeOnly === false) parts.push("value");
  return parts.join(" ");
}

function hasDependency(pkg: ModelPackage, type: DepSection, dependency: string): boolean {
  return Object.hasOwn(sectionOf(pkg, type), dependency);
}

function sectionOf(
  pkg: ModelPackage,
  type: DepSection,
): { readonly [name: string]: string } {
  if (type === DEP_SECTION.DEPENDENCIES) return pkg.dependencies;
  if (type === DEP_SECTION.DEV_DEPENDENCIES) return pkg.devDependencies;
  return pkg.peerDependencies;
}

function withSection(
  pkg: ModelPackage,
  type: DepSection,
  section: { readonly [name: string]: string },
): ModelPackage {
  if (type === DEP_SECTION.DEPENDENCIES) return { ...pkg, dependencies: section };
  if (type === DEP_SECTION.DEV_DEPENDENCIES) return { ...pkg, devDependencies: section };
  return { ...pkg, peerDependencies: section };
}

function withDependency(
  pkg: ModelPackage,
  type: DepSection,
  dependency: string,
  version: string,
): ModelPackage {
  return withSection(pkg, type, { ...sectionOf(pkg, type), [dependency]: version });
}

function withoutDependency(pkg: ModelPackage, type: DepSection, dependency: string): ModelPackage {
  const section: { [name: string]: string } = { ...sectionOf(pkg, type) };
  delete section[dependency];
  return withSection(pkg, type, section);
}

function memberPointer(type: DepSection, dependency: string): string {
  return `/${type}/${escapePointerToken(dependency)}`;
}

function escapePointerToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function unescapePointerToken(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function pointerTokens(pointer: string): readonly string[] | undefined {
  if (pointer === "" || !pointer.startsWith("/")) return undefined;
  return pointer.split("/").slice(1).map(unescapePointerToken);
}

function pointersOverlap(left: string, right: string): boolean {
  const a = pointerTokens(left);
  const b = pointerTokens(right);
  if (a === undefined || b === undefined) return left === right;
  const count = Math.min(a.length, b.length);
  for (let i = 0; i < count; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
