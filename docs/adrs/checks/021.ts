import type { Check, Query, Violation } from "adr-fitness";

const VIEWER_MAIN = "packages/viewer/src/main.ts";
const THREE_PACKAGE = "three";

function importsThree(
  query: Query,
  globs: string | readonly string[],
  typeOnly: "include" | "exclude",
  skipFrom?: string,
): Violation[] {
  const modules = query.modules(globs);
  const violations: Violation[] = [];
  for (const imp of query.importsFrom(modules, { typeOnly })) {
    if (imp.target.kind !== "external" || imp.target.name !== THREE_PACKAGE) continue;
    if (skipFrom !== undefined && imp.from === skipFrom) continue;
    violations.push({
      message: `${imp.from} imports ${THREE_PACKAGE}`,
      file: imp.at.file,
      line: imp.at.line,
    });
  }
  return violations;
}

export const onlyMainImportsThree: Check = (query) =>
  importsThree(query, "packages/viewer/src/**/*.ts", "exclude", VIEWER_MAIN);

export const sceneAndHelpersAvoidThree: Check = (query) =>
  importsThree(
    query,
    ["packages/viewer/src/scene.ts", "packages/viewer/src/helpers.ts"],
    "include",
  );
