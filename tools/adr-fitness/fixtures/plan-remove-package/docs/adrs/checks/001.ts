import type { Query, Violation } from "adr-fitness";

export function appPresent(query: Query): readonly Violation[] {
  const found = query.packages("app");
  if (found.length === 0) {
    return [{ message: "package app is absent" }];
  }
  return [];
}
