import type { Check, Violation } from "adr-fitness";
import { edgeViolation, filesystemImportViolations, workspaceEdges } from "./helpers.js";

const PARSER_PACKAGE = "@sw3d/parser-typescript";
const ANALYZE_PACKAGE = "@sw3d/analyze";
const MODEL_PACKAGE = "@sw3d/model";
const COMPOSE_PACKAGE = "@sw3d/compose";
const LAYOUT_PACKAGE = "@sw3d/layout";
const VIEWER_PACKAGE = "@sw3d/viewer";

/** The six pipeline packages, by name. */
const PIPELINE_PACKAGES: readonly string[] = [
  MODEL_PACKAGE,
  PARSER_PACKAGE,
  COMPOSE_PACKAGE,
  LAYOUT_PACKAGE,
  ANALYZE_PACKAGE,
  VIEWER_PACKAGE,
];

/** Packages that may depend on model and nothing else in the workspace. */
const MODEL_ONLY_PACKAGES: ReadonlySet<string> = new Set([
  PARSER_PACKAGE,
  COMPOSE_PACKAGE,
  LAYOUT_PACKAGE,
  VIEWER_PACKAGE,
]);

/** Packages analyze must depend on. */
const ANALYZE_STEPS: readonly string[] = [PARSER_PACKAGE, COMPOSE_PACKAGE, LAYOUT_PACKAGE];

const PACKAGES_DIR = "packages/";
const ANALYZE_DIR = "packages/analyze/";
const VIEWER_MAIN = "packages/viewer/src/main.ts";

/** Callee texts that issue a fetch. */
const FETCH_CALLEES: readonly string[] = ["fetch", "window.fetch", "globalThis.fetch", "self.fetch"];

export const modelImportsNoWorkspacePackage: Check = (query) => {
  const modules = query.modules("packages/model/**/*.ts");
  const violations: Violation[] = [];
  for (const imp of query.importsFrom(modules, { typeOnly: "include" })) {
    if (
      imp.target.kind === "external" &&
      imp.target.name.startsWith("@sw3d/") &&
      imp.target.name !== MODEL_PACKAGE
    ) {
      violations.push({
        message: `${imp.from} imports ${imp.target.name}`,
        file: imp.at.file,
        line: imp.at.line,
      });
    }
  }
  for (const imp of query.importsFrom(modules)) {
    if (imp.target.kind === "module" && !imp.target.path.startsWith("packages/model/")) {
      violations.push({
        message: `${imp.from} imports ${imp.target.path}`,
        file: imp.at.file,
        line: imp.at.line,
      });
    }
  }
  return violations;
};

export const pureStepsDoNotImportFs: Check = (query) => {
  const modules = query.modules(["packages/compose/**/*.ts", "packages/layout/**/*.ts"]);
  return filesystemImportViolations(query, modules);
};

export const nothingDependsOnAnalyze: Check = (query) => {
  const packages = query.packages("@sw3d/*");
  const violations: Violation[] = [];
  for (const pkg of packages) {
    if (pkg.name === ANALYZE_PACKAGE) continue;
    const listed = [
      ...Object.keys(pkg.dependencies),
      ...Object.keys(pkg.devDependencies),
      ...Object.keys(pkg.peerDependencies),
    ];
    for (const name of listed) {
      if (name !== ANALYZE_PACKAGE) continue;
      violations.push({
        message: `${pkg.name} depends on ${ANALYZE_PACKAGE}`,
        file: pkg.at.file,
        line: pkg.at.line,
      });
    }
  }
  return violations;
};

export const viewerDoesNotImportParser: Check = (query) => {
  const modules = query.modules("packages/viewer/**/*.ts");
  const violations: Violation[] = [];
  for (const imp of query.importsFrom(modules, { typeOnly: "include" })) {
    if (imp.target.kind === "external" && imp.target.name === PARSER_PACKAGE) {
      violations.push({
        message: `${imp.from} imports ${imp.target.name}`,
        file: imp.at.file,
        line: imp.at.line,
      });
      continue;
    }
    if (
      imp.target.kind === "module" &&
      imp.target.path.startsWith("packages/parser-typescript/")
    ) {
      violations.push({
        message: `${imp.from} imports ${imp.target.path}`,
        file: imp.at.file,
        line: imp.at.line,
      });
    }
  }
  return violations;
};

export const parserDependsOnModelOnly: Check = (query) => {
  const packages = query.packages("@sw3d/parser-typescript");
  const violations: Violation[] = [];
  for (const pkg of packages) {
    for (const name of Object.keys(pkg.dependencies)) {
      if (!name.startsWith("@sw3d/") || name === MODEL_PACKAGE) continue;
      violations.push({
        message: `${pkg.name} depends on ${name}`,
        file: pkg.at.file,
        line: pkg.at.line,
      });
    }
  }
  return violations;
};

export const stepsDependOnModelOnly: Check = (query) =>
  workspaceEdges(query)
    .filter((edge) => MODEL_ONLY_PACKAGES.has(edge.from) && edge.to !== MODEL_PACKAGE)
    .map(edgeViolation);

export const nothingImportsAnalyze: Check = (query) =>
  workspaceEdges(query)
    .filter((edge) => edge.via === "import" && edge.to === ANALYZE_PACKAGE)
    .map(edgeViolation);

export const onlyAnalyzeImportsFs: Check = (query) => {
  const modules = query
    .modules(`${PACKAGES_DIR}*/**`)
    .filter((module) => !module.path.startsWith(ANALYZE_DIR));
  return filesystemImportViolations(query, modules);
};

export const pipelineIsSixPackages: Check = (query) => {
  const packages = query
    .packages(["*", "@*/*"])
    .filter((pkg) => pkg.directory.startsWith(PACKAGES_DIR));
  const found = new Set(packages.map((pkg) => pkg.name));
  const violations: Violation[] = [];
  for (const pkg of packages) {
    if (PIPELINE_PACKAGES.includes(pkg.name)) continue;
    violations.push({
      message: `${pkg.directory} is package ${pkg.name}, which is not one of the six pipeline packages`,
      file: pkg.at.file,
      line: pkg.at.line,
    });
  }
  for (const name of PIPELINE_PACKAGES) {
    if (!found.has(name)) violations.push({ message: `pipeline package ${name} is missing` });
  }
  return violations;
};

export const analyzeUsesStepsNotViewer: Check = (query) => {
  const analyze = query.packages(ANALYZE_PACKAGE);
  const violations: Violation[] = [];
  for (const pkg of analyze) {
    for (const step of ANALYZE_STEPS) {
      if (step in pkg.dependencies) continue;
      violations.push({
        message: `${ANALYZE_PACKAGE} does not list ${step} in dependencies`,
        file: pkg.at.file,
        line: pkg.at.line,
      });
    }
  }
  const toViewer = workspaceEdges(query).filter(
    (edge) => edge.from === ANALYZE_PACKAGE && edge.to === VIEWER_PACKAGE,
  );
  return [...violations, ...toViewer.map(edgeViolation)];
};

export const onlyMainFetches: Check = (query) => {
  const modules = query.modules(`${PACKAGES_DIR}viewer/**`);
  const violations: Violation[] = [];
  const calls = query.callsIn(modules, FETCH_CALLEES);
  for (const call of calls) {
    if (call.module === VIEWER_MAIN) continue;
    violations.push({
      message: `${call.module} calls ${call.callee}; only ${VIEWER_MAIN} may fetch`,
      file: call.at.file,
      line: call.at.line,
    });
  }
  const inMain = calls.filter((call) => call.module === VIEWER_MAIN);
  if (inMain.length !== 1) {
    violations.push({
      message: `${VIEWER_MAIN} has ${inMain.length} fetch calls; expected exactly one, the world.json load`,
      file: VIEWER_MAIN,
    });
  }
  return violations;
};
