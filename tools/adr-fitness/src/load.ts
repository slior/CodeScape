import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AdrFile, MetaFailure, ProjectConfig, Sidecar } from "./types.js";
import { parseSidecar } from "./sidecar.js";
import { comparePath } from "./paths.js";

export interface LoadResult {
  readonly adrs: readonly AdrFile[];
  readonly sidecars: readonly Sidecar[];
  readonly presentSidecarPaths: readonly string[];
  readonly loadErrors: readonly MetaFailure[];
  readonly readError?: string;
}

const SIDECAR_SUFFIX = ".fitness.yaml";

function sidecarPathForMd(mdPath: string): string {
  return mdPath.slice(0, -".md".length) + SIDECAR_SUFFIX;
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
  const entrySet = new Set(entries);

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

    const scName = name.slice(0, -".md".length) + SIDECAR_SUFFIX;
    if (!entrySet.has(scName)) continue;

    const scPath = sidecarPathForMd(adrPath);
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

    sidecars.push(parseSidecar(scPath, scText));
  }

  return {
    adrs: sortAdrs(adrs),
    sidecars: sortSidecars(sidecars),
    presentSidecarPaths,
    loadErrors: [],
  };
}
