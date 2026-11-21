import type { Query, Violation } from "adr-fitness";

export function expressionOnly(query: Query): readonly Violation[] {
  const modules = query.modules("src/a.ts");
  for (const entry of modules) {
    const kinds = query.statementsOf(entry);
    if (kinds.length === 1 && kinds[0] === "expression") {
      return [{
        message: "src/a.ts statements are exactly [expression]",
        file: entry.path,
      }];
    }
  }
  return [];
}
