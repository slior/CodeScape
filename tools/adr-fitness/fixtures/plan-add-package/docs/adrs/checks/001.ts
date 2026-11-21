import type { Query, Violation } from "adr-fitness";

export function noExtra(query: Query): readonly Violation[] {
  query.modules("src/**");
  const extras = query.packages("extra", { allowEmpty: true });
  const violations: Violation[] = [];
  for (const entry of extras) {
    violations.push({
      message: `package ${entry.name} is present`,
      file: entry.at.file,
      line: entry.at.line,
    });
  }
  return violations;
}
