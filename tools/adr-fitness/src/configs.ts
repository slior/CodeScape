import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import ts from "typescript";
import { readPointer } from "./json-pointer.js";
import type { CompilerOptionsJson, JsonValue, ModelConfig, ModelPackage } from "./model.js";
import { relativePosix, toPosix } from "./paths.js";

const PACKAGE_JSON_BASENAME = "package.json";

/** Posix token for the current directory. */
const CURRENT_DIRECTORY = ".";

/** Config files are recorded at line 1. They have no statement position. */
const CONFIG_EVIDENCE_LINE = 1;

const TSCONFIG_NAME = "tsconfig";
const TSCONFIG_BASENAME = new RegExp(`^${TSCONFIG_NAME}.*\\.json$`);

/** JSON pointers read from a `package.json` config. */
const PACKAGE_POINTER = {
  NAME: "/name",
  DEPENDENCIES: "/dependencies",
  DEV_DEPENDENCIES: "/devDependencies",
  PEER_DEPENDENCIES: "/peerDependencies",
} as const;

/** TypeScript option names rewritten when compiler options are stored as JSON. */
const STORED_COMPILER_OPTION = {
  BASE_URL: "baseUrl",
  PATHS_BASE_PATH: "pathsBasePath",
  CONFIG_FILE_PATH: "configFilePath",
} as const;

/**
 * Diagnostic 18003: no inputs were found in the config file.
 * `readDirectory` returns nothing, so every tsconfig reports it.
 */
const IGNORED_TSCONFIG_DIAGNOSTIC = 18003;

function isPlainObject(value: unknown): value is { readonly [key: string]: unknown } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null) return true;
  const t = typeof value;
  if (t === "boolean" || t === "number" || t === "string") return true;
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isPlainObject(value)) return false;
  return Object.values(value).every(isJsonValue);
}

function isJsonObject(value: unknown): value is { readonly [key: string]: JsonValue } {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every(isJsonValue);
}

/**
 * Copies compiler options into plain JSON.
 * Fills `baseUrl` from `pathsBasePath` when `baseUrl` is absent, and drops `configFilePath` and `pathsBasePath`.
 *
 * @param options - Compiler options returned by the TypeScript API.
 * @returns A JSON object safe to store on a config.
 */
export function compilerOptionsJson(options: ts.CompilerOptions): CompilerOptionsJson {
  const parsed: unknown = JSON.parse(JSON.stringify(options));
  if (!isJsonObject(parsed)) {
    throw new Error("compilerOptions is not JSON");
  }
  const stored: { [key: string]: JsonValue } = { ...parsed };
  const baseUrl = STORED_COMPILER_OPTION.BASE_URL;
  const pathsBasePath = STORED_COMPILER_OPTION.PATHS_BASE_PATH;
  if (stored[baseUrl] === undefined && typeof stored[pathsBasePath] === "string") {
    stored[baseUrl] = stored[pathsBasePath];
  }
  delete stored[STORED_COMPILER_OPTION.CONFIG_FILE_PATH];
  delete stored[pathsBasePath];
  return stored;
}

interface ParsedFile {
  readonly absPath: string;
  readonly rel: string;
  readonly raw: JsonValue;
}

function pathKeys(absPath: string): string[] {
  const keys = new Set<string>([absPath, toPosix(absPath), resolve(absPath)]);
  try {
    keys.add(realpathSync(absPath));
  } catch {
    // not on disk yet, or not resolvable
  }
  return [...keys, ...[...keys].map(toPosix)];
}

function packageDirectory(configPath: string): string {
  const dir = posix.dirname(toPosix(configPath));
  return dir === CURRENT_DIRECTORY ? "" : dir;
}

/**
 * Reports whether a relative path is treated as a tsconfig.
 *
 * @param rel - Path relative to the project root.
 * @returns `true` when the file should store resolved compiler options.
 */
export function isTsconfigPath(rel: string): boolean {
  const base = posix.basename(rel);
  if (TSCONFIG_BASENAME.test(base)) return true;
  return rel.includes(TSCONFIG_NAME);
}

/**
 * Builds packages from in-memory `package.json` configs.
 * A config whose `name` is not a string is skipped. Does not read the disk.
 *
 * @param configs - Config files already parsed into the model.
 * @returns One package per `package.json` with a string name.
 */
export function packagesFromConfigs(configs: readonly ModelConfig[]): ModelPackage[] {
  const packages: ModelPackage[] = [];
  for (const config of configs) {
    if (posix.basename(config.path) !== PACKAGE_JSON_BASENAME) continue;
    const name = readPointer(config.raw, PACKAGE_POINTER.NAME);
    if (typeof name !== "string") continue;
    packages.push({
      name,
      directory: packageDirectory(config.path),
      dependencies: stringMap(config.raw, PACKAGE_POINTER.DEPENDENCIES),
      devDependencies: stringMap(config.raw, PACKAGE_POINTER.DEV_DEPENDENCIES),
      peerDependencies: stringMap(config.raw, PACKAGE_POINTER.PEER_DEPENDENCIES),
      at: { file: config.path, line: CONFIG_EVIDENCE_LINE },
    });
  }
  return packages;
}

function stringMap(raw: JsonValue, pointer: string): { readonly [name: string]: string } {
  const value = readPointer(raw, pointer);
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

/**
 * Config files parsed from disk, plus packages derived from `package.json`.
 * `error` is set when a file could not be read or its compiler options could not be resolved.
 */
export interface ParsedConfigFiles {
  /** Parsed configs. Empty when `error` is set. */
  configs: ModelConfig[];
  /** Packages taken from `package.json` names. Empty when `error` is set. */
  packages: ModelPackage[];
  /** Relative path or message for the file that failed. */
  error?: string;
}

function fail(error: string): ParsedConfigFiles {
  return { configs: [], packages: [], error };
}

function parseOneFile(root: string, absPath: string): { file: ParsedFile } | { error: string } {
  const rel = relativePosix(root, absPath);
  let text: string;
  try {
    text = readFileSync(absPath, "utf8");
  } catch {
    return { error: rel };
  }
  const parsed = ts.parseConfigFileTextToJson(absPath, text);
  if (parsed.error !== undefined) {
    return { error: rel };
  }
  if (!isJsonValue(parsed.config)) {
    return { error: rel };
  }
  return { file: { absPath, rel, raw: parsed.config } };
}

function configMatches(config: ModelConfig, fileName: string, posixName: string, root: string): boolean {
  if (config.path === posixName || config.path === fileName) return true;
  if (root !== "") {
    const keys = pathKeys(join(root, config.path));
    return keys.some((key) => key === fileName || key === posixName || toPosix(key) === posixName);
  }
  return posixName.endsWith(`/${config.path}`);
}

function findConfig(
  configs: readonly ModelConfig[],
  fileName: string,
  root: string,
): ModelConfig | undefined {
  const posixName = toPosix(fileName);
  let best: ModelConfig | undefined;
  for (const config of configs) {
    if (!configMatches(config, fileName, posixName, root)) continue;
    if (best === undefined || config.path.length > best.path.length) {
      best = config;
    }
  }
  return best;
}

/** Reads `extends` targets from `configs` before the disk. An empty root never touches the disk. */
function configParseHost(
  configs: readonly ModelConfig[],
  root: string,
  rooted: boolean,
): ts.ParseConfigHost {
  return {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: () => [],
    fileExists(fileName: string): boolean {
      if (findConfig(configs, fileName, root) !== undefined) return true;
      return rooted ? ts.sys.fileExists(fileName) : false;
    },
    readFile(fileName: string): string | undefined {
      const found = findConfig(configs, fileName, root);
      if (found !== undefined) return JSON.stringify(found.raw);
      return rooted ? ts.sys.readFile(fileName) : undefined;
    },
  };
}

/**
 * Resolves compiler options for one tsconfig.
 * `extends` targets that are in `configs` use that config's raw JSON.
 * An extends path that is not in the model is read from disk, as Plan 2 does.
 * Does not re-read `config`'s own file.
 *
 * @param root - Project directory. An empty string skips disk reads for `extends`.
 * @param config - The tsconfig whose options are resolved.
 * @param configs - Configs already in the model, used for in-memory `extends`.
 * @returns The stored compiler options, or `undefined` when the file is not a tsconfig or resolution fails.
 */
export function compilerOptionsFromRaw(
  root: string,
  config: ModelConfig,
  configs: readonly ModelConfig[],
): CompilerOptionsJson | undefined {
  if (!isTsconfigPath(config.path)) return undefined;
  const rooted = root !== "";
  // JSON clone, not a prototype check: structuredClone can yield another realm's objects.
  const json: unknown = JSON.parse(JSON.stringify(config.raw));
  const absPath = rooted ? join(root, config.path) : config.path;
  const basePath = rooted ? dirname(absPath) : packageDirectory(config.path) || CURRENT_DIRECTORY;
  const parsed = ts.parseJsonConfigFileContent(
    json,
    configParseHost(configs, root, rooted),
    basePath,
    undefined,
    absPath,
  );
  const remaining = parsed.errors.filter((d) => d.code !== IGNORED_TSCONFIG_DIAGNOSTIC);
  if (remaining.length > 0) return undefined;
  return compilerOptionsJson(parsed.options);
}

/**
 * Checks that a `package.json` config has a string `name`.
 *
 * @param config - One parsed config file.
 * @returns An error when `name` is missing or not a string, otherwise `undefined`.
 */
export function packageNameError(config: ModelConfig): string | undefined {
  if (posix.basename(config.path) !== PACKAGE_JSON_BASENAME) return undefined;
  const name = readPointer(config.raw, PACKAGE_POINTER.NAME);
  if (typeof name !== "string") return `${config.path}: name must be a string`;
  return undefined;
}

function withCompilerOptions(
  root: string,
  draft: ModelConfig,
  drafts: readonly ModelConfig[],
): { config: ModelConfig } | { error: string } {
  if (!isTsconfigPath(draft.path)) return { config: draft };
  let compilerOptions: CompilerOptionsJson | undefined;
  try {
    compilerOptions = compilerOptionsFromRaw(root, draft, drafts);
  } catch {
    return { error: draft.path };
  }
  if (compilerOptions === undefined) return { error: draft.path };
  return {
    config: {
      path: draft.path,
      raw: draft.raw,
      compilerOptions,
      at: draft.at,
    },
  };
}

/**
 * Reads package and tsconfig files into model configs and packages.
 * Tsconfig `extends` is resolved through the files in this call, then from disk.
 *
 * @param root - Project directory. Paths in the result are relative to it.
 * @param absolutePaths - Absolute paths of the config files to read.
 * @returns Parsed configs and packages, or an `error` naming the file that failed.
 */
export function parseConfigFiles(root: string, absolutePaths: readonly string[]): ParsedConfigFiles {
  const drafts: ModelConfig[] = [];
  for (const absPath of absolutePaths) {
    const result = parseOneFile(root, absPath);
    if ("error" in result) return fail(result.error);
    drafts.push({
      path: result.file.rel,
      raw: result.file.raw,
      at: { file: result.file.rel, line: CONFIG_EVIDENCE_LINE },
    });
  }

  const configs: ModelConfig[] = [];
  for (const draft of drafts) {
    const resolved = withCompilerOptions(root, draft, drafts);
    if ("error" in resolved) return fail(resolved.error);
    configs.push(resolved.config);
  }

  for (const config of configs) {
    const nameError = packageNameError(config);
    if (nameError !== undefined) return fail(nameError);
  }

  return { configs, packages: packagesFromConfigs(configs) };
}
