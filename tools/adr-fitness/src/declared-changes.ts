import { parse } from "yaml";
import type { ImportKind, StatementKind } from "./model.js";

const FENCE_INFO = "adr-fitness";
const OPEN_FENCE = new RegExp("^```" + FENCE_INFO + "\\s*$");
const CLOSE_FENCE = /^```\s*$/;

/** Plan lines are 1-based. The opening fence is recorded at `index + LINE_ORIGIN`. */
const LINE_ORIGIN = 1;

/** YAML key of a block that declares no model edits. */
const CHANGES_FIELD = "changes";

/**
 * Parse errors callers compare to decide whether a plan contained a block.
 */
export const DECLARED_CHANGES_ERROR = {
  MISSING_BLOCK: `missing ${FENCE_INFO} declared-changes block`,
  MULTIPLE_BLOCKS: `multiple ${FENCE_INFO} declared-changes blocks`,
} as const;

/**
 * Shape of one declared-changes block.
 * `none` means the plan changes nothing. `lists` means the block names model edits.
 */
export const DECLARED_CHANGES_KIND = {
  NONE: "none",
  LISTS: "lists",
} as const;

/**
 * Whether a declared-changes block is empty or a set of edit lists.
 */
export type DeclaredChangesKind = (typeof DECLARED_CHANGES_KIND)[keyof typeof DECLARED_CHANGES_KIND];

/**
 * A package.json dependency map a declared change can edit.
 * Omitted `type` means `dependencies`.
 */
export const DEP_SECTION = {
  DEPENDENCIES: "dependencies",
  DEV_DEPENDENCIES: "devDependencies",
  PEER_DEPENDENCIES: "peerDependencies",
} as const;

/**
 * One of `dependencies`, `devDependencies`, or `peerDependencies`.
 */
export type DepSection = (typeof DEP_SECTION)[keyof typeof DEP_SECTION];

/**
 * Every dependency map, in package.json order.
 * A removal with no `type` applies to each of these.
 */
export const DEP_SECTIONS: readonly DepSection[] = [
  DEP_SECTION.DEPENDENCIES,
  DEP_SECTION.DEV_DEPENDENCIES,
  DEP_SECTION.PEER_DEPENDENCIES,
];

/**
 * YAML keys allowed in a `lists` declared-changes block.
 * Each key is one RepoModel dimension that Query can read.
 */
export const DECLARED_CHANGE_LIST = {
  ADD_PACKAGES: "addPackages",
  REMOVE_PACKAGES: "removePackages",
  ADD_MODULES: "addModules",
  REMOVE_MODULES: "removeModules",
  ADD_IMPORTS: "addImports",
  REMOVE_IMPORTS: "removeImports",
  ADD_PACKAGE_DEPENDENCIES: "addPackageDependencies",
  REMOVE_PACKAGE_DEPENDENCIES: "removePackageDependencies",
  SET_CONFIG: "setConfig",
  REMOVE_CONFIG: "removeConfig",
  ADD_CALLS: "addCalls",
  REMOVE_CALLS: "removeCalls",
  ADD_EXPORTS: "addExports",
  REMOVE_EXPORTS: "removeExports",
  SET_TOP_LEVEL_STATEMENTS: "setTopLevelStatements",
} as const;

/**
 * A YAML key allowed in a `lists` declared-changes block.
 */
export type DeclaredChangeList = (typeof DECLARED_CHANGE_LIST)[keyof typeof DECLARED_CHANGE_LIST];

/**
 * Declared-change list names in the order plans and reports use.
 */
export const DECLARED_CHANGE_LISTS: readonly DeclaredChangeList[] = [
  DECLARED_CHANGE_LIST.ADD_PACKAGES,
  DECLARED_CHANGE_LIST.REMOVE_PACKAGES,
  DECLARED_CHANGE_LIST.ADD_MODULES,
  DECLARED_CHANGE_LIST.REMOVE_MODULES,
  DECLARED_CHANGE_LIST.ADD_IMPORTS,
  DECLARED_CHANGE_LIST.REMOVE_IMPORTS,
  DECLARED_CHANGE_LIST.ADD_PACKAGE_DEPENDENCIES,
  DECLARED_CHANGE_LIST.REMOVE_PACKAGE_DEPENDENCIES,
  DECLARED_CHANGE_LIST.SET_CONFIG,
  DECLARED_CHANGE_LIST.REMOVE_CONFIG,
  DECLARED_CHANGE_LIST.ADD_CALLS,
  DECLARED_CHANGE_LIST.REMOVE_CALLS,
  DECLARED_CHANGE_LIST.ADD_EXPORTS,
  DECLARED_CHANGE_LIST.REMOVE_EXPORTS,
  DECLARED_CHANGE_LIST.SET_TOP_LEVEL_STATEMENTS,
];

const DECLARED_CHANGE_LIST_SET = new Set<string>(DECLARED_CHANGE_LISTS);

/**
 * One import added or removed by a declared-changes list.
 */
export interface DeclaredImportChange {
  /** Module path that contains the import. */
  from: string;
  /** Specifier text as written. */
  specifier: string;
  kind?: ImportKind;
  /** `true` for `import type` and `export type`. */
  typeOnly?: boolean;
}

/**
 * One call added or removed by a declared-changes list.
 */
export interface DeclaredCallChange {
  /** Module path that contains the call. */
  module: string;
  /** Callee text, matched exactly. */
  callee: string;
}

/**
 * The single `adr-fitness` block in a plan.
 * `none` declares that the plan changes no model dimension.
 * `lists` names the packages, modules, imports, dependencies, config, calls, exports, and statements to add or remove.
 */
export interface DeclaredChanges {
  readonly kind: DeclaredChangesKind;
  /** 1-based line of the opening fence in the plan file. */
  readonly blockLine: number;
  readonly [DECLARED_CHANGE_LIST.ADD_PACKAGES]?: readonly { name: string; directory: string }[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_PACKAGES]?: readonly { name: string }[];
  readonly [DECLARED_CHANGE_LIST.ADD_MODULES]?: readonly { path: string; package?: string }[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_MODULES]?: readonly { path: string }[];
  readonly [DECLARED_CHANGE_LIST.ADD_IMPORTS]?: readonly DeclaredImportChange[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_IMPORTS]?: readonly DeclaredImportChange[];
  readonly [DECLARED_CHANGE_LIST.ADD_PACKAGE_DEPENDENCIES]?: readonly {
    package: string;
    dependency: string;
    version: string;
    type?: DepSection;
  }[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_PACKAGE_DEPENDENCIES]?: readonly {
    package: string;
    dependency: string;
    type?: DepSection;
  }[];
  readonly [DECLARED_CHANGE_LIST.SET_CONFIG]?: readonly { file: string; path: string; value: unknown }[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_CONFIG]?: readonly { file: string; path: string }[];
  readonly [DECLARED_CHANGE_LIST.ADD_CALLS]?: readonly DeclaredCallChange[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_CALLS]?: readonly DeclaredCallChange[];
  readonly [DECLARED_CHANGE_LIST.ADD_EXPORTS]?: readonly { module: string; name: string; from?: string }[];
  readonly [DECLARED_CHANGE_LIST.REMOVE_EXPORTS]?: readonly { module: string; name: string }[];
  readonly [DECLARED_CHANGE_LIST.SET_TOP_LEVEL_STATEMENTS]?: readonly {
    module: string;
    kinds: readonly StatementKind[];
  }[];
}

/**
 * A parsed declared-changes block, or the error that kept it from parsing.
 */
export type ParseBlockResult =
  | { readonly ok: true; readonly changes: DeclaredChanges }
  | { readonly ok: false; readonly error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fenceBody(
  lines: readonly string[],
  openIndex: number,
): { readonly body: string; readonly next: number } | undefined {
  const line = lines[openIndex];
  if (line === undefined || !OPEN_FENCE.test(line)) return undefined;
  const bodyLines: string[] = [];
  let i = openIndex + 1;
  while (i < lines.length && !CLOSE_FENCE.test(lines[i]!)) {
    bodyLines.push(lines[i]!);
    i += 1;
  }
  return { body: bodyLines.join("\n"), next: i < lines.length ? i + 1 : i };
}

function findAdrFitnessBlocks(
  planMarkdown: string,
): { readonly blockLine: number; readonly body: string }[] {
  const lines = planMarkdown.split(/\r?\n/);
  const blocks: { blockLine: number; body: string }[] = [];
  let i = 0;
  while (i < lines.length) {
    const fence = fenceBody(lines, i);
    if (fence !== undefined) {
      blocks.push({ blockLine: i + LINE_ORIGIN, body: fence.body });
      i = fence.next;
      continue;
    }
    i += 1;
  }
  return blocks;
}

function parseYamlBody(
  body: string,
): { ok: true; doc: Record<string, unknown> } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = parse(body);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `YAML parse error: ${message}` };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: "declared-changes block must be a YAML object" };
  }
  return { ok: true, doc: parsed };
}

function buildListsChanges(blockLine: number, doc: Record<string, unknown>): ParseBlockResult {
  const keys = Object.keys(doc);
  for (const key of keys) {
    if (!DECLARED_CHANGE_LIST_SET.has(key)) {
      return { ok: false, error: `unknown top-level key: ${key}` };
    }
    const value = doc[key];
    if (!Array.isArray(value)) {
      return { ok: false, error: `${key} must be a list` };
    }
  }

  const changes: DeclaredChanges = { kind: DECLARED_CHANGES_KIND.LISTS, blockLine };
  for (const key of keys) {
    (changes as unknown as Record<string, unknown>)[key] = doc[key];
  }
  return { ok: true, changes };
}

/**
 * Reads the single `adr-fitness` fence in a plan.
 * `changes: none` yields kind `none`. Any other object must use only the declared-change list names.
 *
 * @param planMarkdown - Full plan markdown.
 * @returns The parsed block, or an error when the fence is missing, repeated, or not a list object.
 */
export function parseDeclaredChangesBlock(planMarkdown: string): ParseBlockResult {
  const blocks = findAdrFitnessBlocks(planMarkdown);
  if (blocks.length === 0) {
    return { ok: false, error: DECLARED_CHANGES_ERROR.MISSING_BLOCK };
  }
  if (blocks.length > 1) {
    return { ok: false, error: DECLARED_CHANGES_ERROR.MULTIPLE_BLOCKS };
  }

  const block = blocks[0]!;
  const yamlResult = parseYamlBody(block.body);
  if (!yamlResult.ok) {
    return yamlResult;
  }
  const doc = yamlResult.doc;
  const keys = Object.keys(doc);

  if (
    keys.length === 1 &&
    keys[0] === CHANGES_FIELD &&
    doc[CHANGES_FIELD] === DECLARED_CHANGES_KIND.NONE
  ) {
    return { ok: true, changes: { kind: DECLARED_CHANGES_KIND.NONE, blockLine: block.blockLine } };
  }

  if (keys.includes(CHANGES_FIELD)) {
    return {
      ok: false,
      error: `${CHANGES_FIELD} must be ${DECLARED_CHANGES_KIND.NONE} when no list keys are present`,
    };
  }

  return buildListsChanges(block.blockLine, doc);
}
