import type { Check, Package, Violation } from "adr-fitness";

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
