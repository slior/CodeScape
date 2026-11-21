import type { Query, Violation } from "adr-fitness";

export function leftPadDep(query: Query): readonly Violation[] {
  const packages = query.packages("app");
  const violations: Violation[] = [];
  for (const entry of packages) {
    if (entry.dependencies["left-pad"] !== undefined) {
      violations.push({
        message: "left-pad is in dependencies",
        file: entry.at.file,
        line: entry.at.line,
      });
    }
  }
  return violations;
}
