import type { Check, Violation } from "adr-fitness";
import { filesystemImportViolations } from "./helpers.js";

const PARSER_PACKAGE = "@sw3d/parser-typescript";
const ANALYZE_PACKAGE = "@sw3d/analyze";
const MODEL_PACKAGE = "@sw3d/model";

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
