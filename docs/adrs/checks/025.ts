import type { Check, StatementKind, Violation } from "adr-fitness";

const ENTRY_PACKAGES = [
  "model",
  "parser-typescript",
  "compose",
  "layout",
  "analyze",
] as const;

const VIEWER_ENTRY = "packages/viewer/src/index.ts";

function isReexportEntry(kind: StatementKind): boolean {
  return kind === "import" || kind === "reexport";
}

export const packageEntriesOnlyReexport: Check = (query) => {
  const violations: Violation[] = [];
  for (const name of ENTRY_PACKAGES) {
    const path = `packages/${name}/src/index.ts`;
    const modules = query.modules(path);
    for (const entry of modules) {
      for (const kind of query.statementsOf(entry)) {
        if (isReexportEntry(kind)) continue;
        violations.push({
          message: `${entry.path} has top-level statement ${kind}`,
          file: entry.at.file,
          line: entry.at.line,
        });
      }
    }
  }
  return violations;
};

export const viewerEntryExportsNothing: Check = (query) => {
  const modules = query.modules(VIEWER_ENTRY);
  const violations: Violation[] = [];
  for (const exp of query.exportsOf(modules)) {
    const from = exp.from === null ? "" : ` from ${exp.from}`;
    violations.push({
      message: `${exp.module} exports ${exp.name}${from}`,
      file: exp.at.file,
      line: exp.at.line,
    });
  }
  return violations;
};
