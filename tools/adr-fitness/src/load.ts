import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AdrFile, MetaFailure, ProjectConfig, Sidecar } from "./types.js";
import { parseSidecar } from "./sidecar.js";
import { comparePath, relativePosix } from "./paths.js";

export interface LoadResult {
  readonly adrs: readonly AdrFile[];
  readonly sidecars: readonly Sidecar[];
  readonly presentSidecarPaths: readonly string[];
  readonly loadErrors: readonly MetaFailure[];
  readonly readError?: string;
}

const SIDECAR_SUFFIX = ".fitness.yaml";

function adrNumberFromSidecarName(name: string, pattern: RegExp): string | undefined {
  const mdName = name.slice(0, -SIDECAR_SUFFIX.length) + ".md";
  if (!pattern.test(mdName)) return undefined;
  return pattern.exec(mdName)?.[1];
}

function sortAdrs(adrs: readonly AdrFile[]): readonly AdrFile[] {
  return [...adrs].sort((a, b) => {
    const na = Number(a.number);
    const nb = Number(b.number);
    if (na !== nb) return na - nb;
    return comparePath(a.path, b.path);
  });
}

function sortSidecars(sidecars: readonly Sidecar[]): readonly Sidecar[] {
  return [...sidecars].sort((a, b) => {
    const na = Number(a.adr);
    const nb = Number(b.adr);
    if (na !== nb) return na - nb;
    return comparePath(a.path, b.path);
  });
}

const emptyResult = (): LoadResult => ({
  adrs: [],
  sidecars: [],
  presentSidecarPaths: [],
  loadErrors: [],
});

export function loadProject(cfg: ProjectConfig): LoadResult {
  let entries: string[];
  try {
    entries = readdirSync(cfg.adrDir);
  } catch (err) {
    return {
      ...emptyResult(),
      readError: `cannot read ${cfg.adrDir}: ${String(err)}`,
    };
  }

  const presentSidecarPaths: string[] = [];
  for (const name of entries) {
    if (name.endsWith(SIDECAR_SUFFIX)) {
      presentSidecarPaths.push(join(cfg.adrDir, name));
    }
  }

  const adrs: AdrFile[] = [];
  const sidecars: Sidecar[] = [];
  const loadErrors: MetaFailure[] = [];

  for (const name of entries) {
    if (!cfg.adrPattern.test(name)) continue;

    const adrPath = join(cfg.adrDir, name);
    let text: string;
    try {
      text = readFileSync(adrPath, "utf8");
    } catch (err) {
      return {
        ...emptyResult(),
        presentSidecarPaths,
        readError: `cannot read ${adrPath}: ${String(err)}`,
      };
    }

    const number = cfg.adrPattern.exec(name)?.[1] ?? "";
    adrs.push({ number, path: adrPath, text });
  }

  for (const name of entries) {
    if (!name.endsWith(SIDECAR_SUFFIX)) continue;

    const scPath = join(cfg.adrDir, name);
    let scText: string;
    try {
      scText = readFileSync(scPath, "utf8");
    } catch (err) {
      return {
        ...emptyResult(),
        presentSidecarPaths,
        readError: `cannot read ${scPath}: ${String(err)}`,
      };
    }

    const expected = adrNumberFromSidecarName(name, cfg.adrPattern);
    const sidecarRel = relativePosix(cfg.root, scPath);

    try {
      const parsed = parseSidecar(scPath, scText);
      if (expected !== undefined && parsed.adr !== expected) {
        loadErrors.push({
          rule: 2,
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
        rule: 2,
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

  return {
    adrs: sortAdrs(adrs),
    sidecars: sortSidecars(sidecars),
    presentSidecarPaths,
    loadErrors,
  };
}
