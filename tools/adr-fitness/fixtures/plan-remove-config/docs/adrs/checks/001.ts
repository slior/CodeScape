import type { Query, Violation } from "adr-fitness";

export function strictPresent(query: Query): readonly Violation[] {
  query.configs("tsconfig.json");
  const strict = query.configValue("tsconfig.json", "/compilerOptions/strict", {
    allowEmpty: true,
  });
  if (strict === undefined) {
    return [{ message: "compilerOptions.strict is absent", file: "tsconfig.json" }];
  }
  return [];
}
