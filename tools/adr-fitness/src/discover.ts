import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import fg from "fast-glob";
import ignore from "ignore";
import picomatch from "picomatch";
import { comparePath, relativePosix } from "./paths.js";
import type { ProjectConfig } from "./types.js";

type IgnoreMatcher = ReturnType<typeof ignore>;

const POSIX_SEPARATOR = "/";

/** A `.gitignore` at the project root has no path segments. Shallower files are applied first. */
const ROOT_GITIGNORE_DEPTH = 0;

const RELATIVE_PATH = {
  ROOT: "",
  SELF: ".",
  PARENT: "..",
  PARENT_DIR: "../",
} as const;

const NODE_MODULES = {
  DIRECTORY: "node_modules",
  GLOB: "**/node_modules/**",
} as const;

const GITIGNORE_GLOB = "**/.gitignore";

/** Tokens in a `.gitignore` line. `ANCHOR` and `DIRECTORY` are both `/`, at opposite ends of a pattern. */
const GITIGNORE_SYNTAX = {
  COMMENT: "#",
  NEGATE: "!",
  ANCHOR: "/",
  DIRECTORY: "/",
  ANY_DIRECTORY: "**/",
} as const;

/**
 * Absolute paths selected for a model build, sorted by path relative to the project root.
 */
export interface DiscoveredPaths {
  /** TypeScript sources. Files under `checksDir`, test globs, and gitignored paths are omitted. */
  readonly sources: readonly string[];
  /** Config files. Gitignored paths are omitted. */
  readonly configs: readonly string[];
}

function globFiles(patterns: readonly string[], root: string): string[] {
  return fg.sync([...patterns], {
    cwd: root,
    absolute: true,
    dot: false,
    ignore: [NODE_MODULES.GLOB],
  });
}

function isInsideDir(absPath: string, dir: string): boolean {
  const rel = relativePosix(dir, absPath);
  return (
    rel === RELATIVE_PATH.ROOT ||
    (rel !== RELATIVE_PATH.PARENT && !rel.startsWith(RELATIVE_PATH.PARENT_DIR))
  );
}

/**
 * Rewrites one nested `.gitignore` line so it applies only under `relativeDir`.
 * Comment and blank lines are dropped. A bare name matches in any subdirectory.
 */
function prefixGitignoreLine(line: string, relativeDir: string): string | undefined {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.startsWith(GITIGNORE_SYNTAX.COMMENT)) return undefined;
  const negated = trimmed.startsWith(GITIGNORE_SYNTAX.NEGATE);
  let body = negated ? trimmed.slice(GITIGNORE_SYNTAX.NEGATE.length) : trimmed;
  const anchored = body.startsWith(GITIGNORE_SYNTAX.ANCHOR);
  if (anchored) body = body.slice(GITIGNORE_SYNTAX.ANCHOR.length);
  const directoryOnly = body.endsWith(GITIGNORE_SYNTAX.DIRECTORY);
  const withoutDirSlash = directoryOnly
    ? body.slice(0, -GITIGNORE_SYNTAX.DIRECTORY.length)
    : body;
  if (!anchored && !withoutDirSlash.includes(POSIX_SEPARATOR)) {
    body = `${GITIGNORE_SYNTAX.ANY_DIRECTORY}${body}`;
  }
  const prefix = `${relativeDir}${POSIX_SEPARATOR}`;
  return `${negated ? GITIGNORE_SYNTAX.NEGATE : ""}${prefix}${body}`;
}

function addNestedGitignore(ig: IgnoreMatcher, content: string, relativeDir: string): void {
  if (relativeDir === RELATIVE_PATH.ROOT || relativeDir === RELATIVE_PATH.SELF) {
    ig.add(content);
    return;
  }
  for (const line of content.split(/\r?\n/)) {
    const prefixed = prefixGitignoreLine(line, relativeDir);
    if (prefixed !== undefined) ig.add(prefixed);
  }
}

function listGitignores(root: string): string[] {
  return fg.sync(GITIGNORE_GLOB, {
    cwd: root,
    absolute: true,
    dot: true,
    ignore: [NODE_MODULES.GLOB],
  });
}

function pathDepth(rel: string): number {
  if (rel === RELATIVE_PATH.ROOT) return ROOT_GITIGNORE_DEPTH;
  return rel.split(POSIX_SEPARATOR).length;
}

function byGitignoreDepth(root: string): (a: string, b: string) => number {
  return (a, b) => {
    const left = relativePosix(root, a);
    const right = relativePosix(root, b);
    const depth = pathDepth(left) - pathDepth(right);
    if (depth !== 0) return depth;
    return comparePath(left, right);
  };
}

function addGitignoreFile(ig: IgnoreMatcher, root: string, gitignorePath: string): void {
  const relFile = relativePosix(root, gitignorePath);
  if (ig.ignores(relFile)) return;
  const content = readFileSync(gitignorePath, "utf8");
  const relativeDir = relativePosix(root, dirname(gitignorePath));
  addNestedGitignore(ig, content, relativeDir);
}

function buildIgnore(root: string): IgnoreMatcher {
  const ig = ignore();
  ig.add(NODE_MODULES.DIRECTORY);
  const gitignores = listGitignores(root).sort(byGitignoreDepth(root));
  for (const gitignorePath of gitignores) {
    addGitignoreFile(ig, root, gitignorePath);
  }
  // A gitignore may negate node_modules. It stays excluded.
  ig.add(NODE_MODULES.DIRECTORY);
  return ig;
}

function byRelativeToRoot(root: string): (a: string, b: string) => number {
  return (a, b) => comparePath(relativePosix(root, a), relativePosix(root, b));
}

function isProjectSource(
  abs: string,
  cfg: ProjectConfig,
  ig: IgnoreMatcher,
  isTestFile: (rel: string) => boolean,
): boolean {
  if (isInsideDir(abs, cfg.checksDir)) return false;
  const rel = relativePosix(cfg.root, abs);
  if (isTestFile(rel)) return false;
  return !ig.ignores(rel);
}

/**
 * Globs source and config files, then drops `node_modules` and gitignored paths.
 * Sources also drop files under `checksDir` and paths matching `testGlobs`.
 * Nested `.gitignore` files apply only inside their directory.
 *
 * @param cfg - Project configuration. `root` is the directory that is searched.
 * @returns Absolute source and config paths, each sorted by relative path.
 */
export function discoverPaths(cfg: ProjectConfig): DiscoveredPaths {
  const ig = buildIgnore(cfg.root);
  const isTestFile = cfg.testGlobs.length === 0 ? () => false : picomatch([...cfg.testGlobs]);

  const sources = globFiles(cfg.sources, cfg.root)
    .filter((abs) => isProjectSource(abs, cfg, ig, isTestFile))
    .sort(byRelativeToRoot(cfg.root));

  const configs = globFiles(cfg.configFiles, cfg.root)
    .filter((abs) => !ig.ignores(relativePosix(cfg.root, abs)))
    .sort(byRelativeToRoot(cfg.root));

  return { sources, configs };
}
