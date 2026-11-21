import type { Query, Violation } from "adr-fitness";

export function addedModule(query: Query): readonly Violation[] {
  query.modules("src/a.ts");
  const added = query.modules("src/added.ts", { allowEmpty: true });
  if (added.length > 0) {
    return [{ message: "module src/added.ts exists", file: "src/added.ts" }];
  }
  return [];
}
