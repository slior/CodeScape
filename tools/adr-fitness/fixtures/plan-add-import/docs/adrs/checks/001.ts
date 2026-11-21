import type { Query, Violation } from "adr-fitness";

export function noFs(query: Query): readonly Violation[] {
  const modules = query.modules("src/**");
  const violations: Violation[] = [];
  for (const entry of query.importsFrom(modules)) {
    if (
      entry.specifier === "fs" &&
      entry.target.kind === "external" &&
      entry.target.name === "node:fs"
    ) {
      violations.push({
        message: `${entry.from} imports node:fs`,
        file: entry.from,
        line: entry.at.line,
      });
    }
  }
  return violations;
}
