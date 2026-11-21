import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSidecar } from "./sidecar.js";
import { comparePath, relativePosix } from "./paths.js";
import { META_RULE, type AdrFile, type MetaFailure, type ProjectConfig, type Sidecar } from "./types.js";

/**
 * Filename suffix of an ADR markdown file.
 */
export const ADR_MARKDOWN_SUFFIX = ".md";

/**
 * Filename suffix of the sidecar beside an ADR.
 * Swapping this for the markdown suffix turns one path into the other.
 */
export const SIDECAR_SUFFIX = ".fitness.yaml";

const TEXT_ENCODING = "utf8";

/** First capture group of `adrPattern`. That group is the ADR number. */
const ADR_NUMBER_GROUP = 1;

/**
 * ADRs and sidecars read from one ADR directory.
 * `readError` stops the load. `loadErrors` are sidecar problems, and the other lists are still returned.
 */
export interface LoadResult {
  /** Markdown files whose names match `adrPattern`, sorted by ADR number. */
  readonly adrs: readonly AdrFile[];
  /** Sidecars that parsed and whose `adr` matches the file name, sorted by ADR number. */
  readonly sidecars: readonly Sidecar[];
  /** Absolute path of every sidecar in the directory, including ones that failed to parse. */
  readonly presentSidecarPaths: readonly string[];
  /** Sidecar parse failures and `adr` values that do not match the file name. */
  readonly loadErrors: readonly MetaFailure[];
  /** Set when the directory or a file in it cannot be read. */
  readonly readError?: string;
}

function adrNumberFromSidecarName(name: string, pattern: RegExp): string | undefined {
  const mdName = name.slice(0, -SIDECAR_SUFFIX.length) + ADR_MARKDOWN_SUFFIX;
  if (!pattern.test(mdName)) return undefined;
  return pattern.exec(mdName)?.[ADR_NUMBER_GROUP];
}

function byNumberThenPath(numberA: string, pathA: string, numberB: string, pathB: string): number {
  const na = Number(numberA);
  const nb = Number(numberB);
  if (na !== nb) return na - nb;
  return comparePath(pathA, pathB);
}

function sortAdrs(adrs: readonly AdrFile[]): readonly AdrFile[] {
  return [...adrs].sort((a, b) => byNumberThenPath(a.number, a.path, b.number, b.path));
}

function sortSidecars(sidecars: readonly Sidecar[]): readonly Sidecar[] {
  return [...sidecars].sort((a, b) => byNumberThenPath(a.adr, a.path, b.adr, b.path));
}

function emptyResult(): LoadResult {
  return {
    adrs: [],
    sidecars: [],
    presentSidecarPaths: [],
    loadErrors: [],
  };
}

function readFailure(path: string, err: unknown): string {
  return `cannot read ${path}: ${String(err)}`;
}

function adrDirectoryEntries(adrDir: string): { entries: string[] } | { readError: string } {
  try {
    return { entries: readdirSync(adrDir) };
  } catch (err) {
    return { readError: readFailure(adrDir, err) };
  }
}

function sidecarPathsIn(adrDir: string, entries: readonly string[]): string[] {
  const paths: string[] = [];
  for (const name of entries) {
    if (name.endsWith(SIDECAR_SUFFIX)) paths.push(join(adrDir, name));
  }
  return paths;
}

function readAdrFiles(
  cfg: ProjectConfig,
  entries: readonly string[],
): { adrs: AdrFile[] } | { readError: string } {
  const adrs: AdrFile[] = [];
  for (const name of entries) {
    if (!cfg.adrPattern.test(name)) continue;
    const adrPath = join(cfg.adrDir, name);
    let text: string;
    try {
      text = readFileSync(adrPath, TEXT_ENCODING);
    } catch (err) {
      return { readError: readFailure(adrPath, err) };
    }
    const number = cfg.adrPattern.exec(name)?.[ADR_NUMBER_GROUP] ?? "";
    adrs.push({ number, path: adrPath, text });
  }
  return { adrs };
}

function readSidecarFiles(
  cfg: ProjectConfig,
  entries: readonly string[],
): { sidecars: Sidecar[]; loadErrors: MetaFailure[] } | { readError: string } {
  const sidecars: Sidecar[] = [];
  const loadErrors: MetaFailure[] = [];
  for (const name of entries) {
    if (!name.endsWith(SIDECAR_SUFFIX)) continue;
    const scPath = join(cfg.adrDir, name);
    let scText: string;
    try {
      scText = readFileSync(scPath, TEXT_ENCODING);
    } catch (err) {
      return { readError: readFailure(scPath, err) };
    }

    const expected = adrNumberFromSidecarName(name, cfg.adrPattern);
    const sidecarRel = relativePosix(cfg.root, scPath);
    try {
      const parsed = parseSidecar(scPath, scText);
      if (expected !== undefined && parsed.adr !== expected) {
        loadErrors.push({
          rule: META_RULE.SIDECAR_PARSE,
          adr: expected,
          message: `${sidecarRel}: adr: is "${parsed.adr}" but the ADR file's number is "${expected}"`,
          file: sidecarRel,
        });
        continue;
      }
      sidecars.push(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const failure: MetaFailure = {
        rule: META_RULE.SIDECAR_PARSE,
        message: `${sidecarRel}: ${msg}`,
        file: sidecarRel,
      };
      if (expected !== undefined) {
        loadErrors.push({ ...failure, adr: expected });
      } else {
        loadErrors.push(failure);
      }
    }
  }
  return { sidecars, loadErrors };
}

/**
 * Reads the ADR directory into markdown files and sidecars.
 * A directory or file that cannot be read sets `readError` and stops. A sidecar that fails to parse stays in `loadErrors`.
 *
 * @param cfg - Project configuration. `adrDir` is the directory that is read.
 * @returns The loaded files. `adrs` and `sidecars` are sorted by ADR number.
 */
export function loadProject(cfg: ProjectConfig): LoadResult {
  const listed = adrDirectoryEntries(cfg.adrDir);
  if ("readError" in listed) return { ...emptyResult(), readError: listed.readError };

  const presentSidecarPaths = sidecarPathsIn(cfg.adrDir, listed.entries);
  const adrs = readAdrFiles(cfg, listed.entries);
  if ("readError" in adrs) {
    return { ...emptyResult(), presentSidecarPaths, readError: adrs.readError };
  }
  const sidecars = readSidecarFiles(cfg, listed.entries);
  if ("readError" in sidecars) {
    return { ...emptyResult(), presentSidecarPaths, readError: sidecars.readError };
  }

  return {
    adrs: sortAdrs(adrs.adrs),
    sidecars: sortSidecars(sidecars.sidecars),
    presentSidecarPaths,
    loadErrors: sidecars.loadErrors,
  };
}
