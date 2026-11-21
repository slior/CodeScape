import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { IMPORT_TARGET_KIND, type RepoModel } from "./model.js";
import { toPosix } from "./paths.js";
import { TYPE_ONLY, createQuery } from "./query.js";

const FIXTURE_REL = "fixtures/api-contract-ref";
const FIXTURE_ABS = fileURLToPath(new URL(`../${FIXTURE_REL}`, import.meta.url));

const ALL_TS_GLOB = "**/*.ts";
const ALL_JSON_GLOB = "**/*.json";
const MISSING_GLOB = "no-such/**";
const PACKAGE_JSON = "package.json";
const NAME_POINTER = "/name";
const ALL_PACKAGES_GLOB = "*";
const TYPESCRIPT_PACKAGE = "typescript";
const JSON_STRINGIFY = "JSON.stringify";
const UTIL_MODULE = "src/util.ts";

const TYPESCRIPT_TARGET = { kind: IMPORT_TARGET_KIND.EXTERNAL, name: TYPESCRIPT_PACKAGE } as const;

/** Indent of the shipped contract. The byte length is part of `checksHash`. */
const CANONICAL_INDENT = 2;

function fixtureRoots(): readonly string[] {
  const roots = new Set<string>([toPosix(FIXTURE_ABS), toPosix(resolve(FIXTURE_ABS))]);
  try {
    roots.add(toPosix(realpathSync(FIXTURE_ABS)));
  } catch {
    // fixture not on disk
  }
  return [...roots];
}

function portableString(value: string): string {
  const posixValue = toPosix(value);
  for (const root of fixtureRoots()) {
    if (posixValue === root) return FIXTURE_REL;
    if (posixValue.startsWith(`${root}/`)) return `${FIXTURE_REL}/${posixValue.slice(root.length + 1)}`;
  }
  return value;
}

function sortKeys(value: unknown): unknown {
  if (typeof value === "string") return portableString(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sortKeys);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    out[key] = sortKeys((value as Record<string, unknown>)[key]);
  }
  return out;
}

function canonicalJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, CANONICAL_INDENT)}\n`;
}

/**
 * Runs the fixed `Query` probes for the contract fixture and returns canonical JSON.
 * Paths inside that fixture are rewritten to `fixtures/api-contract-ref`.
 *
 * @param model - Repository model, normally built from `fixtures/api-contract-ref`.
 * @returns Sorted JSON text, including the trailing newline of the shipped file.
 */
export function computeApiContract(model: RepoModel): string {
  const { query } = createQuery(model, { Array, Object });
  const modules = query.modules(ALL_TS_GLOB);
  const snapshot = {
    callsIn: {
      arrayCallees: query.callsIn(modules, [JSON_STRINGIFY, "require"]),
      stringCallee: query.callsIn(modules, JSON_STRINGIFY),
    },
    configValue: {
      allowEmptyFalse: query.configValue(PACKAGE_JSON, NAME_POINTER, { allowEmpty: false }),
      allowEmptyMissing: query.configValue("no-such.json", NAME_POINTER, { allowEmpty: true }),
      arrayIndex: query.configValue(PACKAGE_JSON, "/items/1"),
      nestedKey: query.configValue(PACKAGE_JSON, "/nested/key"),
      nullable: query.configValue(PACKAGE_JSON, "/nullable"),
      present: query.configValue(PACKAGE_JSON, NAME_POINTER),
      tildeEscape: query.configValue(PACKAGE_JSON, "/slash~1key/tilde~0key"),
    },
    configs: {
      allowEmpty: query.configs(MISSING_GLOB, { allowEmpty: true }),
      allowEmptyFalse: query.configs(ALL_JSON_GLOB, { allowEmpty: false }),
      globArray: query.configs([PACKAGE_JSON, "tsconfig.json"]),
      globString: query.configs(ALL_JSON_GLOB),
    },
    exportsOf: query.exportsOf(modules),
    importersOf: {
      exclude: query.importersOf(TYPESCRIPT_TARGET, { typeOnly: TYPE_ONLY.EXCLUDE }),
      external: query.importersOf(TYPESCRIPT_TARGET),
      include: query.importersOf(TYPESCRIPT_TARGET, { typeOnly: TYPE_ONLY.INCLUDE }),
      module: query.importersOf({ kind: IMPORT_TARGET_KIND.MODULE, path: UTIL_MODULE }),
      only: query.importersOf(TYPESCRIPT_TARGET, { typeOnly: TYPE_ONLY.ONLY }),
      unresolved: query.importersOf({ kind: IMPORT_TARGET_KIND.UNRESOLVED }),
    },
    importsFrom: {
      default: query.importsFrom(modules),
      exclude: query.importsFrom(modules, { typeOnly: TYPE_ONLY.EXCLUDE }),
      include: query.importsFrom(modules, { typeOnly: TYPE_ONLY.INCLUDE }),
      only: query.importsFrom(modules, { typeOnly: TYPE_ONLY.ONLY }),
    },
    modules: {
      allowEmpty: query.modules(MISSING_GLOB, { allowEmpty: true }),
      allowEmptyFalse: query.modules(ALL_TS_GLOB, { allowEmpty: false }),
      globArray: query.modules(["src/index.ts", UTIL_MODULE]),
      globString: modules,
    },
    packages: {
      allowEmpty: query.packages("no-such-*", { allowEmpty: true }),
      allowEmptyFalse: query.packages(ALL_PACKAGES_GLOB, { allowEmpty: false }),
      globArray: query.packages(["api-contract-ref", "lib"]),
      globString: query.packages(ALL_PACKAGES_GLOB),
    },
    statementsOf: Object.fromEntries(modules.map((entry) => [entry.path, query.statementsOf(entry)])),
  };
  return canonicalJson(snapshot);
}

/**
 * Reads the committed contract snapshot beside this module.
 *
 * @returns The text of `api-contract.json`.
 */
export function shippedApiContract(): string {
  return readFileSync(new URL("./api-contract.json", import.meta.url), "utf8");
}
