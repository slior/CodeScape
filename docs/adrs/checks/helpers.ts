import type { Module, Query, Violation } from "adr-fitness";

/** External names treated as filesystem I/O. `node:path` is not in this set. */
const FILESYSTEM_MODULES: ReadonlySet<string> = new Set(["node:fs", "node:fs/promises"]);

/**
 * Imports in `modules` whose resolved external name is `node:fs` or `node:fs/promises`.
 *
 * @param query - Repository model for this claim.
 * @param modules - Modules already selected by the caller.
 * @returns One violation per matching import.
 */
export function filesystemImportViolations(
  query: Query,
  modules: readonly Module[],
): Violation[] {
  const violations: Violation[] = [];
  for (const imp of query.importsFrom(modules, { typeOnly: "include" })) {
    if (imp.target.kind !== "external") continue;
    if (!FILESYSTEM_MODULES.has(imp.target.name)) continue;
    violations.push({
      message: `${imp.from} imports ${imp.target.name}`,
      file: imp.at.file,
      line: imp.at.line,
    });
  }
  return violations;
}
