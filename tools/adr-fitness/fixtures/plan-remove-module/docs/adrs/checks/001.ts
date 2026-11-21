import type { Query, Violation } from "adr-fitness";

export function modulePresent(query: Query): readonly Violation[] {
  const found = query.modules("src/a.ts");
  if (found.length === 0) {
    return [{ message: "module src/a.ts is absent" }];
  }
  return [];
}
