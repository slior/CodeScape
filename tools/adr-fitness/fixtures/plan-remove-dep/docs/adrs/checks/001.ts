import type { Query, Violation } from "adr-fitness";

export function leftPadPresent(query: Query): readonly Violation[] {
  const packages = query.packages("app");
  for (const entry of packages) {
    if (entry.dependencies["left-pad"] === undefined) {
      return [{
        message: "left-pad is absent",
        file: entry.at.file,
        line: entry.at.line,
      }];
    }
  }
  return [];
}
