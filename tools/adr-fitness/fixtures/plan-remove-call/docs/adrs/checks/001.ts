import type { Query, Violation } from "adr-fitness";

export function stringifyCall(query: Query): readonly Violation[] {
  const modules = query.modules("src/a.ts");
  const calls = query.callsIn(modules, "JSON.stringify");
  if (calls.length === 0) {
    return [{ message: "callee JSON.stringify is absent", file: "src/a.ts" }];
  }
  return [];
}
