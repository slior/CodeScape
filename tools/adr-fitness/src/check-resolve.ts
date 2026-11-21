import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import type { CheckLoadFailure } from "./check-load.js";
import { ERROR_FIELD, parseModuleText } from "./parse-module.js";
import { relativePosix } from "./paths.js";

const TEXT_ENCODING = "utf8";

/** Bare specifier a check may import. It is not a file in the closure. */
const ADR_FITNESS_SPECIFIER = "adr-fitness";

const SCRIPT_EXT = {
  TS: ".ts",
  TSX: ".tsx",
  JS: ".js",
  JSX: ".jsx",
} as const;

const INDEX_BASENAME = "index";

/** Import specifiers and relative paths that point at the current directory or its parent. */
const RELATIVE_PATH = {
  SELF: ".",
  PARENT: "..",
  SELF_DIR: "./",
  PARENT_DIR: "../",
} as const;

/**
 * Files a check pulls in, or why the walk stopped.
 *
 * `ok: true` lists absolute paths. The check file is first, then each new dependency.
 * `ok: false` is a read, parse, or import failure. `file` is the file being read when the walk stopped.
 */
export type ClosureResult =
  | { readonly ok: true; readonly files: readonly string[] }
  | { readonly ok: false; readonly message: string; readonly file?: string };

function failedClosure(message: string, file: string): ClosureResult {
  return { ok: false, message, file };
}

function isInsideDir(absPath: string, dir: string): boolean {
  const rel = relativePosix(dir, absPath);
  return rel === "" || (rel !== RELATIVE_PATH.PARENT && !rel.startsWith(RELATIVE_PATH.PARENT_DIR));
}

function isRelativeSpecifier(spec: string): boolean {
  return (
    spec === RELATIVE_PATH.SELF ||
    spec === RELATIVE_PATH.PARENT ||
    spec.startsWith(RELATIVE_PATH.SELF_DIR) ||
    spec.startsWith(RELATIVE_PATH.PARENT_DIR)
  );
}

function noExtensionCandidates(target: string): string[] {
  return [
    `${target}${SCRIPT_EXT.TS}`,
    `${target}${SCRIPT_EXT.TSX}`,
    join(target, `${INDEX_BASENAME}${SCRIPT_EXT.TS}`),
    join(target, `${INDEX_BASENAME}${SCRIPT_EXT.TSX}`),
  ];
}

function resolveRelativeSpecifier(fromFileAbs: string, specifier: string): string | undefined {
  const target = resolve(dirname(fromFileAbs), specifier);
  const ext = extname(specifier);
  let candidates: string[];
  if (specifier === RELATIVE_PATH.SELF || specifier === RELATIVE_PATH.PARENT) {
    candidates = noExtensionCandidates(target);
  } else if (ext === SCRIPT_EXT.TS || ext === SCRIPT_EXT.TSX) {
    candidates = [target];
  } else if (ext === SCRIPT_EXT.JS) {
    const stem = target.slice(0, -ext.length);
    candidates = [`${stem}${SCRIPT_EXT.TS}`, `${stem}${SCRIPT_EXT.TSX}`];
  } else if (ext === SCRIPT_EXT.JSX) {
    candidates = [`${target.slice(0, -ext.length)}${SCRIPT_EXT.TSX}`];
  } else if (ext === "") {
    candidates = noExtensionCandidates(target);
  } else {
    return undefined;
  }
  return candidates.find((path) => existsSync(path));
}

/** Text read from a check file. */
type CheckSourceText = { readonly ok: true; readonly text: string };

/** An import specifier resolved to a file inside the checks directory. */
type ResolvedImportFile = { readonly ok: true; readonly file: string };

function readCheckText(file: string): CheckSourceText | CheckLoadFailure {
  try {
    return { ok: true, text: readFileSync(file, TEXT_ENCODING) };
  } catch (err) {
    return { ok: false, message: String(err) };
  }
}

function resolveImportFile(
  fromFile: string,
  spec: string,
  checksRoot: string,
): ResolvedImportFile | CheckLoadFailure {
  if (!isRelativeSpecifier(spec)) {
    return { ok: false, message: `unsupported import "${spec}"` };
  }
  const resolved = resolveRelativeSpecifier(fromFile, spec);
  if (resolved === undefined) {
    return { ok: false, message: `cannot resolve "${spec}"` };
  }
  const abs = resolve(resolved);
  if (!isInsideDir(abs, checksRoot)) {
    return { ok: false, message: `import "${spec}" resolves outside checksDir` };
  }
  return { ok: true, file: abs };
}

/**
 * Walks the relative imports of one check file and lists the files in its closure.
 *
 * @param checksDir - Directory that contains the check files. An import must stay inside it.
 * @param checkFileAbs - Check file to start from.
 * @returns Absolute paths in visit order, or the failure that stopped the walk. The `adr-fitness` specifier is skipped.
 */
export function resolveCheckClosure(checksDir: string, checkFileAbs: string): ClosureResult {
  const checksRoot = resolve(checksDir);
  const start = resolve(checkFileAbs);
  if (!isInsideDir(start, checksRoot)) {
    return failedClosure(`${start} is outside checksDir`, start);
  }

  const files: string[] = [];
  const seen = new Set<string>();
  const queue = [start];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) break;
    if (seen.has(current)) continue;
    seen.add(current);
    files.push(current);

    const read = readCheckText(current);
    if (!read.ok) return failedClosure(read.message, current);

    const parsed = parseModuleText(relativePosix(checksRoot, current), read.text);
    if (ERROR_FIELD in parsed) return failedClosure(parsed[ERROR_FIELD], current);

    for (const imp of parsed.imports) {
      const spec = imp.specifier;
      if (spec === ADR_FITNESS_SPECIFIER) continue;
      const followed = resolveImportFile(current, spec, checksRoot);
      if (!followed.ok) return failedClosure(followed.message, current);
      if (!seen.has(followed.file)) queue.push(followed.file);
    }
  }

  return { ok: true, files };
}
