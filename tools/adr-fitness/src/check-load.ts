import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { relativePosix } from "./paths.js";
import type { QueryRealm } from "./query.js";

const WRAP_PREFIX = "(function (exports, require, module) {";
const WRAP_SUFFIX = "\n})";
const TIMEOUT_CODE = "ERR_SCRIPT_EXECUTION_TIMEOUT";
const TEXT_ENCODING = "utf8";

/** vm runs promise reactions after the script that queued them, so a check cannot outlive the timeout on a microtask. */
const MICROTASK_MODE = "afterEvaluate" as const;

/** Stack frames number the first line and column as 1. Source maps number them as 0. */
const STACK_ORIGIN = 1;
const SOURCE_MAP_ORIGIN = 0;

const REALM_GLOBAL = {
  MATH: "Math",
  ARRAY: "Array",
  OBJECT: "Object",
  DATE: "Date",
} as const;

/** Bare specifier a check may require. The runtime value is a frozen empty object. */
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

const ABSENT_GLOBALS = [
  "process",
  "fetch",
  "Buffer",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "clearTimeout",
] as const;

/** Names of the vm globals used to pass host values into a script without leaving them there. */
const SLOT = {
  FACTORY: "__adrFitnessFactory",
  EXPORTS: "__adrFitnessExports",
  REQUIRE: "__adrFitnessRequire",
  MODULE: "__adrFitnessModule",
  CHECK: "__adrFitnessCheck",
  QUERY: "__adrFitnessQuery",
} as const;

const INVOKE_CHECK = `(function () {
      const c = globalThis.${SLOT.CHECK};
      const q = globalThis.${SLOT.QUERY};
      delete globalThis.${SLOT.CHECK};
      delete globalThis.${SLOT.QUERY};
      return c(q);
    })()`;

const INVOKE_FACTORY = `(function () {
        const f = globalThis.${SLOT.FACTORY};
        const e = globalThis.${SLOT.EXPORTS};
        const r = globalThis.${SLOT.REQUIRE};
        const m = globalThis.${SLOT.MODULE};
        delete globalThis.${SLOT.FACTORY};
        delete globalThis.${SLOT.EXPORTS};
        delete globalThis.${SLOT.REQUIRE};
        delete globalThis.${SLOT.MODULE};
        f(e, r, m);
      })()`;

const SOURCE_MAP_COMMENT = /[#@] sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/]+=*)/;

type SlotName = (typeof SLOT)[keyof typeof SLOT];

type MappedSource = {
  readonly map: SourceMap;
  readonly prefixLength: number;
};

type StackMaps = Map<string, MappedSource>;

/**
 * Timeout while evaluating a check module.
 * The message names the file relative to the checks directory.
 * Callers report that message as a failed load.
 */
class ModuleTimeoutError extends Error {
  constructor(readonly file: string) {
    super(`timed out during module evaluation (${file})`);
    this.name = "ModuleTimeoutError";
  }
}

/**
 * Thrown when the check function itself exceeds its timeout.
 *
 * The message is `timed out`. A timeout while evaluating a module is reported as text instead of this error.
 */
export class CheckTimeoutError extends Error {
  /**
   * Creates the error thrown to the check runner.
   *
   * @returns An error whose message is `timed out`.
   */
  constructor() {
    super("timed out");
    this.name = "CheckTimeoutError";
  }
}

interface ClaimContext {
  readonly context: vm.Context;
  readonly realm: QueryRealm;
}

/**
 * A function export loaded from a check file, plus the source maps that rewrite its stack.
 */
export interface LoadedExport {
  /** Check function. It receives the sandboxed query. */
  readonly fn: (query: unknown) => unknown;
  /** Source maps for the files evaluated while loading this export, keyed by absolute path. */
  readonly maps: StackMaps;
  /** Absolute path of the check file that exported `fn`. */
  readonly entryFile: string;
}

/**
 * A check file could not be evaluated, or it did not export the requested function.
 */
export type CheckLoadFailure = {
  readonly ok: false;
  readonly message: string;
};

/**
 * Where to evaluate a check file and how long each module may run.
 */
export type CheckFileArgs = {
  /** vm context from {@link createClaimContext}. */
  readonly context: vm.Context;
  /** Directory that contains the check files. A require must stay inside it. */
  readonly checksDir: string;
  /** Check file to evaluate. */
  readonly entryFile: string;
  /** Milliseconds allowed for each module evaluation and for the check call. */
  readonly timeoutMs: number;
  /** Files the closure resolver allowed this check to load. */
  readonly allowedFiles: readonly string[];
};

type EvaluatedCheckFile =
  | {
      readonly ok: true;
      readonly exports: Record<string, unknown>;
      readonly maps: StackMaps;
      readonly entryFile: string;
    }
  | CheckLoadFailure;

type CjsModule = { exports: Record<string, unknown> };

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

function isTimeoutError(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && "code" in err && (err as { code?: unknown }).code === TIMEOUT_CODE,
  );
}

function deleteGlobal(context: vm.Context, name: string): void {
  vm.runInContext(`delete ${name}`, context);
}

/**
 * Builds the vm context a check runs in, with host globals removed.
 *
 * @returns The context, and that context's `Array` and `Object` so query results use the check's constructors.
 */
export function createClaimContext(): ClaimContext {
  const context = vm.createContext({}, { microtaskMode: MICROTASK_MODE });
  const intrinsicMath = vm.runInContext(REALM_GLOBAL.MATH, context) as Math;
  const intrinsicArray = vm.runInContext(REALM_GLOBAL.ARRAY, context) as ArrayConstructor;
  const intrinsicObject = vm.runInContext(REALM_GLOBAL.OBJECT, context) as ObjectConstructor;
  deleteGlobal(context, REALM_GLOBAL.DATE);
  context.Math = Object.create(intrinsicMath, {
    random: {
      get() {
        throw new ReferenceError("Math.random is not defined");
      },
    },
  });
  for (const name of ABSENT_GLOBALS) deleteGlobal(context, name);
  return { context, realm: { Array: intrinsicArray, Object: intrinsicObject } };
}

function sourceMapFromOutput(outputText: string): SourceMap | undefined {
  const match = outputText.match(SOURCE_MAP_COMMENT);
  if (match?.[1] === undefined) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(match[1], "base64").toString(TEXT_ENCODING)) as ConstructorParameters<
      typeof SourceMap
    >[0];
    return new SourceMap(payload);
  } catch {
    return undefined;
  }
}

function transpileFile(absPath: string): string {
  const source = readFileSync(absPath, TEXT_ENCODING);
  const emitted = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      inlineSourceMap: true,
    },
    fileName: absPath,
  });
  return emitted.outputText;
}

function remapFrame(
  genLine: number,
  genCol: number,
  info: MappedSource,
): { readonly line: number; readonly column: number } | undefined {
  let col = genCol - STACK_ORIGIN;
  if (genLine === STACK_ORIGIN) col -= info.prefixLength;
  if (col < SOURCE_MAP_ORIGIN) col = SOURCE_MAP_ORIGIN;
  const entry = info.map.findEntry(genLine - STACK_ORIGIN, col);
  if (!("originalLine" in entry) || !("originalSource" in entry)) return undefined;
  if (typeof entry.originalLine !== "number" || typeof entry.originalSource !== "string") return undefined;
  const originalColumn = typeof entry.originalColumn === "number" ? entry.originalColumn : SOURCE_MAP_ORIGIN;
  return { line: entry.originalLine + STACK_ORIGIN, column: originalColumn + STACK_ORIGIN };
}

function remapStack(stack: string, maps: StackMaps): string {
  return stack
    .split("\n")
    .map((line) => {
      for (const [filename, info] of maps) {
        const token = `${filename}:`;
        const idx = line.indexOf(token);
        if (idx === -1) continue;
        const rest = line.slice(idx + token.length);
        const match = /^(\d+):(\d+)/.exec(rest);
        if (match === null) continue;
        const mapped = remapFrame(Number(match[1]), Number(match[2]), info);
        if (mapped === undefined) continue;
        return `${line.slice(0, idx)}${filename}:${mapped.line}:${mapped.column}${rest.slice(match[0].length)}`;
      }
      return line;
    })
    .join("\n");
}

function errorFields(err: unknown): { readonly message?: string; readonly stack?: string } {
  if (err === null || typeof err !== "object") return {};
  const rec = err as { message?: unknown; stack?: unknown };
  const fields: { message?: string; stack?: string } = {};
  if (typeof rec.message === "string") fields.message = rec.message;
  if (typeof rec.stack === "string") fields.stack = rec.stack;
  return fields;
}

/**
 * Turns a thrown value into the text a claim report shows.
 *
 * @param err - Value caught while loading or calling a check.
 * @param maps - Source maps for the files evaluated in that context.
 * @returns The error message. A stack is rewritten so its lines point at the original TypeScript.
 */
export function formatThrown(err: unknown, maps: StackMaps): string {
  if (err instanceof ModuleTimeoutError || err instanceof CheckTimeoutError) return err.message;
  const fields = errorFields(err);
  if (fields.stack !== undefined) return remapStack(fields.stack, maps);
  if (fields.message !== undefined) return fields.message;
  return String(err);
}

function timedRun(context: vm.Context, code: string, timeout: number, filename: string): unknown {
  return vm.runInContext(code, context, { timeout, filename });
}

function runBound(
  context: vm.Context,
  bindings: readonly (readonly [SlotName, unknown])[],
  releaseOrder: readonly SlotName[],
  code: string,
  timeout: number,
  filename: string,
): unknown {
  for (const [key, value] of bindings) context[key] = value;
  try {
    return timedRun(context, code, timeout, filename);
  } finally {
    for (const key of releaseOrder) delete context[key];
  }
}

/**
 * Calls a loaded check with the query, inside the check's vm context.
 *
 * @param context - Context from {@link createClaimContext}.
 * @param fn - Check function returned by {@link loadExport}.
 * @param query - Sandboxed query passed to `fn`.
 * @param timeoutMs - Milliseconds the call may run.
 * @param filename - Path reported as the script name for a thrown stack.
 * @returns Whatever the check returns.
 * @throws {@link CheckTimeoutError} when the call exceeds `timeoutMs`.
 */
export function callCheck(
  context: vm.Context,
  fn: LoadedExport["fn"],
  query: unknown,
  timeoutMs: number,
  filename: string,
): unknown {
  try {
    return runBound(
      context,
      [
        [SLOT.CHECK, fn],
        [SLOT.QUERY, query],
      ],
      [SLOT.CHECK, SLOT.QUERY],
      INVOKE_CHECK,
      timeoutMs,
      filename,
    );
  } catch (err) {
    if (isTimeoutError(err)) throw new CheckTimeoutError();
    throw err;
  }
}

function requireCheckModule(
  spec: string,
  fromFile: string,
  checksDir: string,
  allowed: ReadonlySet<string>,
  adrFitness: object,
  loadModule: (absPath: string) => CjsModule,
): unknown {
  if (spec === ADR_FITNESS_SPECIFIER) return adrFitness;
  if (!isRelativeSpecifier(spec)) {
    throw new Error(`unsupported require "${spec}"`);
  }
  const resolved = resolveRelativeSpecifier(fromFile, spec);
  if (resolved === undefined) {
    throw new Error(`cannot resolve "${spec}"`);
  }
  const resolvedAbs = resolve(resolved);
  if (!isInsideDir(resolvedAbs, checksDir)) {
    throw new Error(`require "${spec}" resolves outside checksDir`);
  }
  if (!allowed.has(resolvedAbs)) {
    throw new Error(`require "${spec}" is not in the check closure`);
  }
  return loadModule(resolvedAbs).exports;
}

function evaluateCheckFile(args: CheckFileArgs): EvaluatedCheckFile {
  const { context, checksDir, entryFile, timeoutMs, allowedFiles } = args;
  const maps: StackMaps = new Map();
  const cache = new Map<string, CjsModule>();
  const adrFitness = Object.freeze({});
  const allowed = new Set(allowedFiles.map((file) => resolve(file)));
  let evaluatingFile: string | undefined;

  function loadModule(absPath: string): CjsModule {
    const existing = cache.get(absPath);
    if (existing !== undefined) return existing;
    const module: CjsModule = { exports: {} };
    cache.set(absPath, module);

    const outputText = transpileFile(absPath);
    const map = sourceMapFromOutput(outputText);
    if (map !== undefined) maps.set(absPath, { map, prefixLength: WRAP_PREFIX.length });

    const wrapped = WRAP_PREFIX + outputText + WRAP_SUFFIX;
    const factory = vm.runInContext(wrapped, context, { filename: absPath });
    if (typeof factory !== "function") {
      throw new Error(`invalid module factory in ${relativePosix(checksDir, absPath)}`);
    }

    const requireFn = (spec: string): unknown =>
      requireCheckModule(spec, absPath, checksDir, allowed, adrFitness, loadModule);

    const previousEvaluating = evaluatingFile;
    evaluatingFile = relativePosix(checksDir, absPath);
    let timedOut = false;
    try {
      runBound(
        context,
        [
          [SLOT.FACTORY, factory],
          [SLOT.EXPORTS, module.exports],
          [SLOT.REQUIRE, requireFn],
          [SLOT.MODULE, module],
        ],
        [SLOT.FACTORY, SLOT.REQUIRE, SLOT.EXPORTS, SLOT.MODULE],
        INVOKE_FACTORY,
        timeoutMs,
        absPath,
      );
    } catch (err) {
      if (err instanceof ModuleTimeoutError || isTimeoutError(err)) {
        timedOut = true;
        throw new ModuleTimeoutError(evaluatingFile);
      }
      throw err;
    } finally {
      if (!timedOut) evaluatingFile = previousEvaluating;
    }
    return module;
  }

  try {
    const loaded = loadModule(resolve(entryFile));
    return {
      ok: true,
      exports: loaded.exports,
      maps,
      entryFile: resolve(entryFile),
    };
  } catch (err) {
    if (err instanceof ModuleTimeoutError) return { ok: false, message: err.message };
    return { ok: false, message: formatThrown(err, maps) };
  }
}

/**
 * Evaluates a check file and returns one named function export.
 *
 * @param args - Check file, vm context, timeout, allowed closure, and the export name.
 * @returns The function and its source maps, or the reason the export could not be loaded.
 */
export function loadExport(
  args: CheckFileArgs & { readonly exportName: string },
): { readonly ok: true; readonly loaded: LoadedExport } | CheckLoadFailure {
  const evaluated = evaluateCheckFile(args);
  if (!evaluated.ok) return evaluated;
  const fn = evaluated.exports[args.exportName];
  if (typeof fn !== "function") {
    return { ok: false, message: `export "${args.exportName}" is not a function` };
  }
  return {
    ok: true,
    loaded: {
      fn: fn as LoadedExport["fn"],
      maps: evaluated.maps,
      entryFile: evaluated.entryFile,
    },
  };
}

/**
 * Evaluates a check file and lists the names of its function exports.
 *
 * @param args - Check file, vm context, timeout, and allowed closure.
 * @returns The export names, or the reason the file could not be evaluated.
 */
export function listFunctionExports(
  args: CheckFileArgs,
): { readonly ok: true; readonly names: readonly string[] } | CheckLoadFailure {
  const evaluated = evaluateCheckFile(args);
  if (!evaluated.ok) return evaluated;
  const names = Object.keys(evaluated.exports).filter((name) => typeof evaluated.exports[name] === "function");
  return { ok: true, names };
}
