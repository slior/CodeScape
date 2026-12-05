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
