import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Violation } from "./check-api.js";
import {
  CheckTimeoutError,
  callCheck,
  createClaimContext,
  formatThrown,
  loadExport,
} from "./check-load.js";
import { resolveCheckClosure } from "./check-resolve.js";
import { createQuery } from "./query.js";
import type { RepoModel } from "./model.js";
import { CHECK_STATUS, type ProjectConfig } from "./types.js";

/**
 * Result of running one claim check.
 *
 * `pass` means the check returned no violations.
 * `violation` means the check returned violations, or the query selection was invalid.
 * `error` means the check could not be run or did not return a violation array.
 */
export type ClaimCheckResult =
  | { readonly status: typeof CHECK_STATUS.PASS }
  | { readonly status: typeof CHECK_STATUS.VIOLATION; readonly violations: readonly Violation[] }
  | { readonly status: typeof CHECK_STATUS.ERROR; readonly message: string };

function isThenable(value: unknown): boolean {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function asViolations(value: unknown): Violation[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Violation[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object") return undefined;
    const rec = item as { message?: unknown; file?: unknown; line?: unknown };
    if (typeof rec.message !== "string") return undefined;
    const violation: { message: string; file?: string; line?: number } = { message: rec.message };
    if (typeof rec.file === "string") violation.file = rec.file;
    if (typeof rec.line === "number") violation.line = rec.line;
    out.push(violation);
  }
  return out;
}

function findCheckFile(checksDir: string, adrNumber: string): string | undefined {
  const tsPath = join(checksDir, `${adrNumber}.ts`);
  if (existsSync(tsPath)) return resolve(tsPath);
  return undefined;
}

/**
 * Loads and runs one claim check against the model.
 *
 * @param args - Project configuration, model, ADR number, and check export name.
 * @returns Pass, violation, or error. An error means the check did not finish as a pass or a violation list.
 */
export function runClaimCheck(args: {
  readonly cfg: ProjectConfig;
  readonly model: RepoModel;
  readonly adrNumber: string;
  readonly exportName: string;
}): ClaimCheckResult {
  const checkFile = findCheckFile(args.cfg.checksDir, args.adrNumber);
  if (checkFile === undefined) {
    return { status: CHECK_STATUS.ERROR, message: `check file not found for ADR ${args.adrNumber}` };
  }

  const closure = resolveCheckClosure(args.cfg.checksDir, checkFile);
  if (!closure.ok) {
    return { status: CHECK_STATUS.ERROR, message: closure.message };
  }

  const { context, realm } = createClaimContext();
  const queryRun = createQuery(args.model, realm);
  const loaded = loadExport({
    context,
    checksDir: args.cfg.checksDir,
    entryFile: checkFile,
    exportName: args.exportName,
    timeoutMs: args.cfg.checkTimeoutMs,
    allowedFiles: closure.files,
  });
  if (!loaded.ok) {
    return { status: CHECK_STATUS.ERROR, message: loaded.message };
  }

  let returned: unknown;
  try {
    returned = callCheck(
      context,
      loaded.loaded.fn,
      queryRun.query,
      args.cfg.checkTimeoutMs,
      loaded.loaded.entryFile,
    );
  } catch (err) {
    if (err instanceof CheckTimeoutError) return { status: CHECK_STATUS.ERROR, message: err.message };
    return { status: CHECK_STATUS.ERROR, message: formatThrown(err, loaded.loaded.maps) };
  }

  if (isThenable(returned)) {
    return { status: CHECK_STATUS.ERROR, message: "check returned a thenable" };
  }

  const selectionError = queryRun.selectionError();
  if (selectionError !== undefined) {
    return { status: CHECK_STATUS.VIOLATION, violations: [{ message: selectionError }] };
  }
  if (!queryRun.inspectedSomething()) {
    return { status: CHECK_STATUS.VIOLATION, violations: [{ message: "inspected nothing" }] };
  }

  const violations = asViolations(returned);
  if (violations === undefined) {
    return { status: CHECK_STATUS.ERROR, message: "check did not return an array of violations" };
  }
  if (violations.length > 0) {
    return { status: CHECK_STATUS.VIOLATION, violations };
  }
  return { status: CHECK_STATUS.PASS };
}
