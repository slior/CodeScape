import type { Check, StatementKind, Violation } from "adr-fitness";
import { filesystemImportViolations } from "./helpers.js";

export const modelHasNoDependencies: Check = (query) => {
  const packages = query.packages("@sw3d/model");
  const violations: Violation[] = [];
  for (const pkg of packages) {
    const dependencyNames = Object.keys(pkg.dependencies);
    const devDependencyNames = Object.keys(pkg.devDependencies);
    if (dependencyNames.length === 0 && devDependencyNames.length === 0) continue;
    const listed = [...dependencyNames, ...devDependencyNames].join(", ");
    violations.push({
      message: `${pkg.name} lists ${listed}`,
      file: pkg.at.file,
      line: pkg.at.line,
    });
  }
  return violations;
};

export const modelDoesNotImportFs: Check = (query) => {
  const modules = query.modules("packages/model/**/*.ts");
  return filesystemImportViolations(query, modules);
};

const MODEL_SRC = "packages/model/src/";
const TYPES_MODULE = `${MODEL_SRC}types.ts`;
const IDS_MODULE = `${MODEL_SRC}ids.ts`;
const SERIALIZE_MODULE = `${MODEL_SRC}serialize.ts`;
const INDEX_MODULE = `${MODEL_SRC}index.ts`;
const SERIALIZE_WORLD = "serializeWorld";

/** Statement kinds that carry behavior when they appear at the top level. */
const BEHAVIOR_STATEMENTS: ReadonlySet<StatementKind> = new Set(["expression", "other"]);

/** Statement kinds a pure re-export entry may contain. */
const ENTRY_STATEMENTS: ReadonlySet<StatementKind> = new Set(["import", "reexport"]);

/** The modules src/index.ts re-exports. */
const INDEX_SOURCES: readonly string[] = [TYPES_MODULE, IDS_MODULE, SERIALIZE_MODULE];

export const typesModuleIsTypeOnly: Check = (query) => {
  const violations: Violation[] = [];
  for (const module of query.modules(TYPES_MODULE)) {
    for (const kind of query.statementsOf(module)) {
      if (!BEHAVIOR_STATEMENTS.has(kind)) continue;
      violations.push({ message: `${module.path} has a top-level ${kind} statement`, file: module.path });
    }
  }
  const all = query.modules("packages/*/**");
  for (const imp of query.importsFrom(all, { typeOnly: "exclude" })) {
    if (imp.target.kind !== "module" || imp.target.path !== TYPES_MODULE) continue;
    violations.push({
      message: `${imp.from} imports ${TYPES_MODULE} at runtime`,
      file: imp.at.file,
      line: imp.at.line,
    });
  }
  return violations;
};

export const serializeWorldLivesInSerialize: Check = (query) => {
  const violations: Violation[] = [];
  const own = query.exportsOf(query.modules(SERIALIZE_MODULE));
  if (!own.some((exp) => exp.name === SERIALIZE_WORLD && exp.from === null)) {
    violations.push({ message: `${SERIALIZE_MODULE} does not define ${SERIALIZE_WORLD}`, file: SERIALIZE_MODULE });
  }
  for (const exp of query.exportsOf(query.modules("packages/*/**"))) {
    if (exp.name !== SERIALIZE_WORLD || exp.from !== null || exp.module === SERIALIZE_MODULE) continue;
    violations.push({
      message: `${exp.module} defines another ${SERIALIZE_WORLD}`,
      file: exp.at.file,
      line: exp.at.line,
    });
  }
  return violations;
};

export const modelHasNoDependenciesAndNoFsImports: Check = (query) => [
  ...modelHasNoDependencies(query),
  ...modelDoesNotImportFs(query),
];

export const modelIndexReexportsThreeModules: Check = (query) => {
  const violations: Violation[] = [];
  const index = query.modules(INDEX_MODULE);
  for (const module of index) {
    for (const kind of query.statementsOf(module)) {
      if (ENTRY_STATEMENTS.has(kind)) continue;
      violations.push({ message: `${module.path} has a top-level ${kind} statement`, file: module.path });
    }
  }
  for (const exp of query.exportsOf(index)) {
    if (exp.from !== null) continue;
    violations.push({ message: `${INDEX_MODULE} defines ${exp.name} itself`, file: exp.at.file, line: exp.at.line });
  }
  const sources = new Set<string>();
  for (const imp of query.importsFrom(index, { typeOnly: "include" })) {
    if (imp.kind !== "reexport") continue;
    const target = imp.target.kind === "module" ? imp.target.path : imp.specifier;
    sources.add(target);
    if (INDEX_SOURCES.includes(target)) continue;
    violations.push({ message: `${INDEX_MODULE} re-exports ${target}`, file: imp.at.file, line: imp.at.line });
  }
  for (const source of INDEX_SOURCES) {
    if (sources.has(source)) continue;
    violations.push({ message: `${INDEX_MODULE} does not re-export ${source}`, file: INDEX_MODULE });
  }
  return violations;
};
