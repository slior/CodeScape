import type { Check, JsonValue, Violation } from "adr-fitness";

const NODE_PACKAGES = [
  "model",
  "parser-typescript",
  "compose",
  "layout",
  "analyze",
] as const;

const TEST_COMMAND = "/targets/test/options/command";
const JEST_BIN = "jest/bin/jest.js";
const JEST_CONFIG = "--config jest.config.cjs";

function projectJson(name: string): string {
  return `packages/${name}/project.json`;
}

function runsJestWithConfig(value: JsonValue | undefined): boolean {
  return (
    typeof value === "string" && value.includes(JEST_BIN) && value.includes(JEST_CONFIG)
  );
}

export const nodePackagesHaveJestConfig: Check = (query) => {
  const violations: Violation[] = [];
  for (const name of NODE_PACKAGES) {
    const file = projectJson(name);
    const command = query.configValue(file, TEST_COMMAND);
    if (runsJestWithConfig(command)) continue;
    violations.push({
      message: `${file} targets.test.options.command does not run ${JEST_BIN} with ${JEST_CONFIG}`,
      file,
    });
  }
  return violations;
};

const ROOT_PACKAGE_JSON = "package.json";
const VIEWER_PROJECT_JSON = "packages/viewer/project.json";
const VIEWER_PACKAGE = "@sw3d/viewer";
const VIEWER_TEST_EXECUTOR = "@sw3d/viewer:test";

/** Jest tooling pinned in the root devDependencies. */
const JEST_TOOLS: Readonly<Record<string, string>> = {
  jest: "29.7.0",
  "ts-jest": "29.4.14",
  "@types/jest": "29.5.14",
};

/** Escapes a package name for use as one JSON Pointer token. */
function pointerToken(name: string): string {
  return name.replace(/~/g, "~0").replace(/\//g, "~1");
}

export const rootPinsJestTooling: Check = (query) => {
  const violations: Violation[] = [];
  for (const [tool, expected] of Object.entries(JEST_TOOLS)) {
    const pointer = `/devDependencies/${pointerToken(tool)}`;
    const version = query.configValue(ROOT_PACKAGE_JSON, pointer, { allowEmpty: true });
    if (version === expected) continue;
    violations.push({
      message: `${ROOT_PACKAGE_JSON} devDependencies ${tool} is ${String(version)}, expected ${expected}`,
      file: ROOT_PACKAGE_JSON,
    });
  }
  return violations;
};

export const viewerTestTargetIsNotJest: Check = (query) => {
  const violations: Violation[] = [];
  const executor = query.configValue(VIEWER_PROJECT_JSON, "/targets/test/executor", { allowEmpty: true });
  if (executor !== VIEWER_TEST_EXECUTOR) {
    violations.push({
      message: `${VIEWER_PROJECT_JSON} test executor is ${String(executor)}, expected ${VIEWER_TEST_EXECUTOR}`,
      file: VIEWER_PROJECT_JSON,
    });
  }
  const command = query.configValue(VIEWER_PROJECT_JSON, TEST_COMMAND, { allowEmpty: true });
  if (typeof command === "string" && command.includes("jest")) {
    violations.push({ message: `${VIEWER_PROJECT_JSON} test command runs Jest`, file: VIEWER_PROJECT_JSON });
  }
  for (const pkg of query.packages(VIEWER_PACKAGE)) {
    for (const section of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
      for (const name of Object.keys(section)) {
        if (!(name in JEST_TOOLS)) continue;
        violations.push({ message: `${pkg.name} lists ${name}`, file: pkg.at.file, line: pkg.at.line });
      }
    }
  }
  return violations;
};
