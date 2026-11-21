import type { Query, Violation } from "adr-fitness";

export function noEval(query: Query): readonly Violation[] {
  const modules = query.modules("src/**");
  const violations: Violation[] = [];
  for (const entry of query.callsIn(modules, "eval")) {
    violations.push({
      message: `${entry.module} calls eval`,
      file: entry.module,
      line: entry.at.line,
    });
  }
  return violations;
}
