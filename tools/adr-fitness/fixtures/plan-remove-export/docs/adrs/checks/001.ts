import type { Query, Violation } from "adr-fitness";

export function secretExport(query: Query): readonly Violation[] {
  const modules = query.modules("src/a.ts");
  let found = false;
  for (const entry of query.exportsOf(modules)) {
    if (entry.name === "secret") found = true;
  }
  if (!found) {
    return [{ message: "export secret is absent", file: "src/a.ts" }];
  }
  return [];
}
