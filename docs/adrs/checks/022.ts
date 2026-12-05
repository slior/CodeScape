import type { Check, Package, Query, Violation } from "adr-fitness";

const VIEWER_PACKAGE = "@sw3d/viewer";
const VITEST = "vitest";

const NODE_PACKAGES = [
  "@sw3d/model",
  "@sw3d/parser-typescript",
  "@sw3d/compose",
  "@sw3d/layout",
  "@sw3d/analyze",
] as const;

function listsVitest(pkg: Package): boolean {
  return (
    Object.keys(pkg.dependencies).includes(VITEST) ||
    Object.keys(pkg.devDependencies).includes(VITEST)
  );
}

function packageNamed(packages: readonly Package[], name: string): Package | undefined {
  for (const pkg of packages) {
    if (pkg.name === name) return pkg;
  }
  return undefined;
}

export const viewerUsesVitest: Check = (query) => {
  const packages = query.packages(VIEWER_PACKAGE);
  const violations: Violation[] = [];
  for (const pkg of packages) {
    if (listsVitest(pkg)) continue;
    violations.push({
      message: `${pkg.name} does not list ${VITEST}`,
      file: pkg.at.file,
      line: pkg.at.line,
    });
  }
  return violations;
};

export const nodePackagesDoNotUseVitest: Check = (query) => {
  const packages = query.packages(NODE_PACKAGES);
  const violations: Violation[] = [];
  for (const name of NODE_PACKAGES) {
    const pkg = packageNamed(packages, name);
    if (pkg === undefined) {
      violations.push({ message: `${name} is not a package` });
      continue;
    }
    if (!listsVitest(pkg)) continue;
    violations.push({
      message: `${pkg.name} lists ${VITEST}`,
      file: pkg.at.file,
      line: pkg.at.line,
    });
  }
  return violations;
};

const VIEWER_PROJECT = "packages/viewer/project.json";
const ANALYZE_PROJECT = "packages/analyze/project.json";
const VIEWER_TEST_EXECUTOR = "@sw3d/viewer:test";
const JEST_BIN = "jest/bin/jest.js";
const JEST_CONFIG = "--config jest.config.cjs";

function testTarget(query: Query, project: string): { executor: unknown; command: unknown } {
  return {
    executor: query.configValue(project, "/targets/test/executor", { allowEmpty: true }),
    command: query.configValue(project, "/targets/test/options/command", { allowEmpty: true }),
  };
}

export const viewerOffJestAnalyzeOnJest: Check = (query) => {
  const violations: Violation[] = [];
  const viewer = testTarget(query, VIEWER_PROJECT);
  if (viewer.executor !== VIEWER_TEST_EXECUTOR) {
    violations.push({ message: `${VIEWER_PROJECT} test executor is ${String(viewer.executor)}, expected ${VIEWER_TEST_EXECUTOR}`, file: VIEWER_PROJECT });
  }
  if (typeof viewer.command === "string" && viewer.command.includes("jest")) {
    violations.push({ message: `${VIEWER_PROJECT} test command runs Jest`, file: VIEWER_PROJECT });
  }
  const analyze = testTarget(query, ANALYZE_PROJECT);
  if (!(typeof analyze.command === "string" && analyze.command.includes(JEST_BIN) && analyze.command.includes(JEST_CONFIG))) {
    violations.push({ message: `${ANALYZE_PROJECT} test command does not run ${JEST_BIN} ${JEST_CONFIG}`, file: ANALYZE_PROJECT });
  }
  return violations;
};
