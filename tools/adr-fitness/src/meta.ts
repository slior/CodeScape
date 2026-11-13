import { existsSync } from "node:fs";
import { decisionHash, extractDecisionSection } from "./decision.js";
import type { LoadResult } from "./load.js";
import { comparePath, relativePosix } from "./paths.js";
import type { MetaFailure, ProjectConfig, Sidecar } from "./types.js";

const SIDECAR_SUFFIX = ".fitness.yaml";

export function compareAdr(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) {
    return a === b ? 0 : a === undefined ? 1 : -1;
  }
  const delta = Number(a) - Number(b);
  if (!Number.isNaN(delta) && delta !== 0) return delta;
  return comparePath(a, b);
}

function sortFailures(failures: readonly MetaFailure[]): readonly MetaFailure[] {
  return [...failures].sort(
    (a, b) =>
      a.rule - b.rule ||
      compareAdr(a.adr, b.adr) ||
      comparePath(a.message, b.message),
  );
}

function sidecarPathForMd(mdPath: string): string {
  return mdPath.slice(0, -".md".length) + SIDECAR_SUFFIX;
}

function mdPathForSidecar(sidecarPath: string): string {
  return sidecarPath.slice(0, -SIDECAR_SUFFIX.length) + ".md";
}

function pairedAdrForSidecar(
  sidecar: Sidecar,
  loaded: LoadResult,
): (typeof loaded.adrs)[number] | undefined {
  const mdPath = mdPathForSidecar(sidecar.path);
  return loaded.adrs.find((adr) => adr.path === mdPath);
}

export function runMetaChecks(
  cfg: ProjectConfig,
  loaded: LoadResult,
): readonly MetaFailure[] {
  const failures: MetaFailure[] = [];
  const presentSidecarSet = new Set(loaded.presentSidecarPaths);

  for (const adr of loaded.adrs) {
    const scPath = sidecarPathForMd(adr.path);
    if (presentSidecarSet.has(scPath)) continue;
    const adrRel = relativePosix(cfg.root, adr.path);
    const sidecarRel = relativePosix(cfg.root, scPath);
    failures.push({
      rule: 1,
      adr: adr.number,
      message: `${adrRel} has no sidecar (expected ${sidecarRel})`,
      file: adrRel,
    });
  }

  for (const scPath of loaded.presentSidecarPaths) {
    const mdPath = mdPathForSidecar(scPath);
    if (existsSync(mdPath)) continue;
    const sidecarRel = relativePosix(cfg.root, scPath);
    failures.push({
      rule: 1,
      message: `${sidecarRel} has no matching ADR file`,
      file: sidecarRel,
    });
  }

  const pairedSidecars: { sidecar: Sidecar; adr: (typeof loaded.adrs)[number] }[] =
    [];
  for (const sidecar of loaded.sidecars) {
    const adr = pairedAdrForSidecar(sidecar, loaded);
    if (adr === undefined || sidecar.adr !== adr.number) continue;
    pairedSidecars.push({ sidecar, adr });
  }

  const claimCounts = new Map<string, number>();
  for (const { sidecar } of pairedSidecars) {
    for (const claim of sidecar.claims) {
      claimCounts.set(claim.id, (claimCounts.get(claim.id) ?? 0) + 1);
    }
  }
  for (const [id, count] of claimCounts) {
    if (count <= 1) continue;
    failures.push({
      rule: 3,
      message: `claim id ${id} appears more than once`,
    });
  }

  for (const { sidecar, adr } of pairedSidecars) {
    const prefix = `${adr.number}.`;
    const sidecarRel = relativePosix(cfg.root, sidecar.path);
    for (const claim of sidecar.claims) {
      if (claim.id.startsWith(prefix)) continue;
      failures.push({
        rule: 3,
        adr: adr.number,
        message: `${sidecarRel}: claim id ${claim.id} does not begin with "${adr.number}."`,
        file: sidecarRel,
      });
    }
  }

  for (const { sidecar, adr } of pairedSidecars) {
    const adrRel = relativePosix(cfg.root, adr.path);
    const sidecarRel = relativePosix(cfg.root, sidecar.path);
    const section = extractDecisionSection(adr.text, cfg.decisionHeading);
    if (section === null) {
      failures.push({
        rule: 4,
        adr: adr.number,
        message: `${adrRel}: no "${cfg.decisionHeading}" section to hash`,
        file: adrRel,
      });
      continue;
    }
    const expected = decisionHash(adr.text, cfg.decisionHeading);
    if (sidecar.decisionHash === expected) continue;
    failures.push({
      rule: 4,
      adr: sidecar.adr,
      message: `${sidecarRel}: decisionHash is stale; run adr-fitness rehash`,
      file: sidecarRel,
    });
  }

  return sortFailures(failures);
}
