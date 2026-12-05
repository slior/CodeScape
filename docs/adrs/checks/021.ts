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

const VIEWER_DIR = "packages/viewer/";
const VIEWER_ENTRY = "packages/viewer/src/index.ts";
const VIEWER_PACKAGE = "@sw3d/viewer";

export const viewerSourceIsPrivate: Check = (query) => {
  const violations: Violation[] = [];
  for (const exp of query.exportsOf(query.modules(VIEWER_ENTRY))) {
    violations.push({ message: `${exp.module} exports ${exp.name}`, file: exp.at.file, line: exp.at.line });
  }
  const outside = query.modules("packages/*/**").filter((module) => !module.path.startsWith(VIEWER_DIR));
  for (const imp of query.importsFrom(outside, { typeOnly: "include" })) {
    const target = imp.target;
    const intoViewer =
      (target.kind === "module" && target.path.startsWith(VIEWER_DIR)) ||
      (target.kind === "external" && (target.name === VIEWER_PACKAGE || target.name.startsWith(`${VIEWER_PACKAGE}/`)));
    if (!intoViewer) continue;
    violations.push({ message: `${imp.from} imports viewer source ${imp.specifier}`, file: imp.at.file, line: imp.at.line });
  }
  return violations;
};
