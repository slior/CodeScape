import type { Query, Violation } from "adr-fitness";

export function strictTrue(query: Query): readonly Violation[] {
  query.configs("tsconfig.json");
  const strict = query.configValue("tsconfig.json", "/compilerOptions/strict", {
    allowEmpty: true,
  });
  if (strict === true) {
    return [{ message: "compilerOptions.strict is true", file: "tsconfig.json" }];
  }
  return [];
}
