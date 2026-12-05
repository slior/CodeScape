import type { Check, Violation } from "adr-fitness";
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
