import type { Query, Violation } from "adr-fitness";

export function noSecret(query: Query): readonly Violation[] {
  const modules = query.modules("src/**");
  const violations: Violation[] = [];
  for (const entry of query.exportsOf(modules)) {
    if (entry.name === "secret") {
      violations.push({
        message: `${entry.module} exports secret`,
        file: entry.module,
        line: entry.at.line,
      });
    }
  }
  return violations;
}
