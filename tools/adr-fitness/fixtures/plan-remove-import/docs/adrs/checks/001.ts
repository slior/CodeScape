import type { Query, Violation } from "adr-fitness";

export function fsImport(query: Query): readonly Violation[] {
  const modules = query.modules("src/**");
  let found = false;
  for (const entry of query.importsFrom(modules)) {
    if (entry.specifier === "fs") found = true;
  }
  if (!found) {
    return [{ message: "the fs import is absent", file: "src/a.ts" }];
  }
  return [];
}
