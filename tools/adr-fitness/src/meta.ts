import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClaimContext, listFunctionExports } from "./check-load.js";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { decisionHash, extractDecisionSection } from "./decision.js";
import { ADR_MARKDOWN_SUFFIX, SIDECAR_SUFFIX, type LoadResult } from "./load.js";
import { comparePath, relativePosix } from "./paths.js";
import { collectClaimTags } from "./tags.js";
import {
  CLAIM_REASON_STATUS,
  META_RULE,
  type AdrFile,
  type MetaFailure,
  type ProjectConfig,
  type Sidecar,
} from "./types.js";

const CHECK_SOURCE_SUFFIX = ".ts";
const API_CONTRACT_FILE = "./api-contract.json";

/**
 * Separator between an ADR number and the rest of a claim id.
 */
export const CLAIM_ID_SEPARATOR = ".";

/** Each claim id may appear on one paired sidecar. */
const MAX_CLAIM_ID_COUNT = 1;

interface PairedSidecar {
  readonly sidecar: Sidecar;
  readonly adr: AdrFile;
}

/**
 * Orders ADR numbers numerically, then by path.
 * An undefined number sorts after a defined one.
 *
 * @param a - One ADR number.
 * @param b - The other ADR number.
 * @returns A negative value when `a` comes first, positive when `b` does, or `0` when they match.
 */
export function compareAdr(a: string | undefined, b: string | undefined): number {
  if (a === undefined || b === undefined) {
    return a === b ? 0 : a === undefined ? 1 : -1;
  }
  const delta = Number(a) - Number(b);
  if (!Number.isNaN(delta) && delta !== 0) return delta;
  return comparePath(a, b);
}

/**
 * Orders meta failures by rule, then ADR number, then message.
 *
 * @param a - One meta failure.
 * @param b - The other meta failure.
 * @returns A negative value when `a` comes first, positive when `b` does, or `0` when they match.
 */
export function compareMetaFailure(a: MetaFailure, b: MetaFailure): number {
  return a.rule - b.rule || compareAdr(a.adr, b.adr) || comparePath(a.message, b.message);
}

function sortFailures(failures: readonly MetaFailure[]): readonly MetaFailure[] {
  return [...failures].sort(compareMetaFailure);
}

function sidecarPathForMd(mdPath: string): string {
  return mdPath.slice(0, -ADR_MARKDOWN_SUFFIX.length) + SIDECAR_SUFFIX;
}

function mdPathForSidecar(sidecarPath: string): string {
  return sidecarPath.slice(0, -SIDECAR_SUFFIX.length) + ADR_MARKDOWN_SUFFIX;
}

function pairedAdrForSidecar(sidecar: Sidecar, loaded: LoadResult): AdrFile | undefined {
  const mdPath = mdPathForSidecar(sidecar.path);
  return loaded.adrs.find((adr) => adr.path === mdPath);
}

function pairedSidecars(loaded: LoadResult): PairedSidecar[] {
  const pairs: PairedSidecar[] = [];
  for (const sidecar of loaded.sidecars) {
    const adr = pairedAdrForSidecar(sidecar, loaded);
    if (adr === undefined || sidecar.adr !== adr.number) continue;
    pairs.push({ sidecar, adr });
  }
  return pairs;
}

function sortedAdrNumbers(numbers: readonly string[]): string[] {
  return [...numbers].sort((a, b) => compareAdr(a, b));
}

function supersessionCycles(adj: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const nodes = new Set<string>();
  for (const [from, outs] of adj) {
    nodes.add(from);
    for (const to of outs) nodes.add(to);
  }

  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  let idx = 0;
  const cyclic: string[][] = [];

  function strongConnect(v: string): void {
    index.set(v, idx);
    lowlink.set(v, idx);
    idx += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!index.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, index.get(w)!));
      }
    }

    if (lowlink.get(v) !== index.get(v)) return;

    const scc: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      scc.push(w);
    } while (w !== v);

    const hasCycle = scc.length > 1 || (adj.get(v)?.has(v) ?? false);
    if (hasCycle) cyclic.push(scc);
  }

  for (const v of sortedAdrNumbers([...nodes])) {
    if (!index.has(v)) strongConnect(v);
  }
  return cyclic;
}

function shippedApiContractBytes(): Uint8Array {
  return new Uint8Array(readFileSync(new URL(API_CONTRACT_FILE, import.meta.url)));
}

function checkFileFor(checksDir: string, adrNumber: string): string {
  return join(checksDir, `${adrNumber}${CHECK_SOURCE_SUFFIX}`);
}

function pairingFailures(cfg: ProjectConfig, loaded: LoadResult): MetaFailure[] {
  const failures: MetaFailure[] = [];
  const presentSidecarSet = new Set(loaded.presentSidecarPaths);

  for (const adr of loaded.adrs) {
    const scPath = sidecarPathForMd(adr.path);
    if (presentSidecarSet.has(scPath)) continue;
    const adrRel = relativePosix(cfg.root, adr.path);
    const sidecarRel = relativePosix(cfg.root, scPath);
    failures.push({
      rule: META_RULE.PAIRING,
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
      rule: META_RULE.PAIRING,
      message: `${sidecarRel} has no matching ADR file`,
      file: sidecarRel,
    });
  }

  return failures;
}

function claimIdFailures(cfg: ProjectConfig, pairs: readonly PairedSidecar[]): MetaFailure[] {
  const failures: MetaFailure[] = [];
  const claimCounts = new Map<string, number>();
  for (const { sidecar } of pairs) {
    for (const claim of sidecar.claims) {
      claimCounts.set(claim.id, (claimCounts.get(claim.id) ?? 0) + 1);
    }
  }
  for (const [id, count] of claimCounts) {
    if (count <= MAX_CLAIM_ID_COUNT) continue;
    failures.push({
      rule: META_RULE.CLAIM_ID,
      message: `claim id ${id} appears more than once`,
    });
  }

  for (const { sidecar, adr } of pairs) {
    const prefix = `${adr.number}${CLAIM_ID_SEPARATOR}`;
    const sidecarRel = relativePosix(cfg.root, sidecar.path);
    for (const claim of sidecar.claims) {
      if (claim.id.startsWith(prefix)) continue;
      failures.push({
        rule: META_RULE.CLAIM_ID,
        adr: adr.number,
        message: `${sidecarRel}: claim id ${claim.id} does not begin with "${prefix}"`,
        file: sidecarRel,
      });
    }
  }

  return failures;
}

function decisionHashFailures(cfg: ProjectConfig, pairs: readonly PairedSidecar[]): MetaFailure[] {
  const failures: MetaFailure[] = [];
  for (const { sidecar, adr } of pairs) {
    const adrRel = relativePosix(cfg.root, adr.path);
    const sidecarRel = relativePosix(cfg.root, sidecar.path);
    const section = extractDecisionSection(adr.text, cfg.decisionHeading);
    if (section === null) {
      failures.push({
        rule: META_RULE.DECISION_HASH,
        adr: adr.number,
        message: `${adrRel}: no "${cfg.decisionHeading}" section to hash`,
        file: adrRel,
      });
      continue;
    }
    const expected = decisionHash(adr.text, cfg.decisionHeading);
    if (sidecar.decisionHash === expected) continue;
    failures.push({
      rule: META_RULE.DECISION_HASH,
      adr: sidecar.adr,
      message: `${sidecarRel}: decisionHash is stale; run adr-fitness rehash`,
      file: sidecarRel,
    });
  }
  return failures;
}

function supersessionFailures(loaded: LoadResult, pairs: readonly PairedSidecar[]): MetaFailure[] {
  const failures: MetaFailure[] = [];
  const adrNumbers = new Set(loaded.adrs.map((adr) => adr.number));
  const supersessionAdj = new Map<string, Set<string>>();
  const addSupersessionEdge = (from: string, to: string): void => {
    let outs = supersessionAdj.get(from);
    if (outs === undefined) {
      outs = new Set();
      supersessionAdj.set(from, outs);
    }
    outs.add(to);
  };

  for (const { sidecar, adr } of pairs) {
    for (const claim of sidecar.claims) {
      if (claim.status !== CLAIM_REASON_STATUS.SUPERSEDED) continue;
      const by = claim.supersededBy;
      if (by === undefined) continue;
      if (!adrNumbers.has(by)) {
        failures.push({
          rule: META_RULE.SUPERSESSION,
          adr: adr.number,
          message: `claim ${claim.id}: supersededBy "${by}" names no ADR`,
        });
        continue;
      }
      addSupersessionEdge(adr.number, by);
    }
  }

  for (const scc of supersessionCycles(supersessionAdj)) {
    const listed = sortedAdrNumbers(scc).join(", ");
    failures.push({
      rule: META_RULE.SUPERSESSION,
      message: `supersededBy forms a cycle through ADRs ${listed}`,
    });
  }

  return failures;
}

function failuresForAdrCheck(args: {
  cfg: ProjectConfig;
  number: string;
  sidecar: Sidecar | undefined;
  contract: Uint8Array;
}): MetaFailure[] {
  const { cfg, number, sidecar, contract } = args;
  const failures: MetaFailure[] = [];
  const checkFile = checkFileFor(cfg.checksDir, number);
  const hasFile = existsSync(checkFile);
  const hasHash = sidecar?.checksHash !== undefined;
  const sidecarRel = sidecar === undefined ? undefined : relativePosix(cfg.root, sidecar.path);
  const checkRel = relativePosix(cfg.root, checkFile);

  if (hasFile && !hasHash) {
    const file = sidecarRel ?? checkRel;
    failures.push({
      rule: META_RULE.CHECKS_HASH,
      adr: number,
      message: `${file}: missing checksHash`,
      file,
    });
  }
  if (!hasFile && hasHash && sidecarRel !== undefined) {
    failures.push({
      rule: META_RULE.CHECKS_HASH,
      adr: number,
      message: `${sidecarRel}: checksHash without a check file`,
      file: sidecarRel,
    });
  }

  if (!hasFile) return failures;

  const closure = resolveCheckClosure(cfg.checksDir, checkFile);
  if (!closure.ok) {
    failures.push({
      rule: META_RULE.CHECKS_HASH,
      adr: number,
      message: `${checkRel}: ${closure.message}`,
      ...(closure.file !== undefined
        ? { file: relativePosix(cfg.root, closure.file) }
        : { file: checkRel }),
    });
    return failures;
  }

  if (hasHash && sidecar !== undefined) {
    const expected = computeChecksHash(contract, cfg.checksDir, closure.files);
    if (sidecar.checksHash !== expected) {
      failures.push({
        rule: META_RULE.CHECKS_HASH,
        adr: sidecar.adr,
        message: `${sidecarRel}: checksHash is stale; run adr-fitness rehash`,
        ...(sidecarRel !== undefined ? { file: sidecarRel } : {}),
      });
    }
  }

  const { context } = createClaimContext();
  const listed = listFunctionExports({
    context,
    checksDir: cfg.checksDir,
    entryFile: checkFile,
    timeoutMs: cfg.checkTimeoutMs,
    allowedFiles: closure.files,
  });
  if (!listed.ok) {
    failures.push({
      rule: META_RULE.CHECK_EXPORT,
      adr: number,
      message: `${checkRel}: ${listed.message}`,
      file: checkRel,
    });
    return failures;
  }

  const functionNames = new Set(listed.names);
  const namedByClaim = new Set<string>();
  for (const claim of sidecar?.claims ?? []) {
    if (claim.check === undefined) continue;
    namedByClaim.add(claim.check);
    if (functionNames.has(claim.check)) continue;
    failures.push({
      rule: META_RULE.CHECK_EXPORT,
      adr: number,
      message: `claim ${claim.id}: check "${claim.check}" is not a function export`,
    });
  }
  for (const name of [...functionNames].sort(comparePath)) {
    if (namedByClaim.has(name)) continue;
    failures.push({
      rule: META_RULE.CHECK_EXPORT,
      adr: number,
      message: `${checkRel}: exported function ${name} is not named by any claim`,
      file: checkRel,
    });
  }

  return failures;
}

function checkFileFailures(
  cfg: ProjectConfig,
  loaded: LoadResult,
  pairs: readonly PairedSidecar[],
  apiContractBytes: Uint8Array | undefined,
): MetaFailure[] {
  if (!existsSync(cfg.checksDir)) return [];

  const sidecarByAdr = new Map<string, Sidecar>();
  for (const sidecar of loaded.sidecars) {
    sidecarByAdr.set(sidecar.adr, sidecar);
  }
  for (const { sidecar, adr } of pairs) {
    sidecarByAdr.set(adr.number, sidecar);
  }

  const numbers = new Set<string>();
  for (const adr of loaded.adrs) {
    if (existsSync(checkFileFor(cfg.checksDir, adr.number))) {
      numbers.add(adr.number);
    }
  }
  for (const sidecar of loaded.sidecars) {
    if (sidecar.checksHash !== undefined) numbers.add(sidecar.adr);
    for (const claim of sidecar.claims) {
      if (claim.check !== undefined) numbers.add(sidecar.adr);
    }
  }

  const contract = apiContractBytes ?? shippedApiContractBytes();
  const failures: MetaFailure[] = [];
  for (const number of sortedAdrNumbers([...numbers])) {
    failures.push(
      ...failuresForAdrCheck({
        cfg,
        number,
        sidecar: sidecarByAdr.get(number),
        contract,
      }),
    );
  }
  return failures;
}

function specTagFailures(cfg: ProjectConfig, pairs: readonly PairedSidecar[]): MetaFailure[] {
  const failures: MetaFailure[] = [];
  const { tags } = collectClaimTags(cfg);
  const claimIds = new Set<string>();
  const specClaims: { id: string; adr: string }[] = [];
  for (const { sidecar, adr } of pairs) {
    for (const claim of sidecar.claims) {
      claimIds.add(claim.id);
      if (claim.spec === true) specClaims.push({ id: claim.id, adr: adr.number });
    }
  }
  for (const { id, adr } of specClaims) {
    const files = tags.get(id);
    if (files !== undefined && files.length > 0) continue;
    failures.push({
      rule: META_RULE.SPEC_TAG,
      adr,
      message: `claim ${id}: spec: true has no tagged test`,
    });
  }
  for (const id of tags.keys()) {
    if (claimIds.has(id)) continue;
    failures.push({
      rule: META_RULE.SPEC_TAG,
      message: `tag [${id}] names no claim`,
    });
  }
  return failures;
}

/**
 * Collects structural failures before claim functions run.
 * Rule 2 stays on load errors. An omitted contract uses the shipped `api-contract.json`.
 *
 * @param cfg - Project configuration.
 * @param loaded - ADRs and sidecars already read from disk.
 * @param apiContractBytes - Contract bytes folded into `checksHash`. Defaults to the shipped file.
 * @returns Failures for rules 1, 3, 4, 5, 6, 7, and 8, sorted by rule, ADR number, then message.
 */
export function runMetaChecks(
  cfg: ProjectConfig,
  loaded: LoadResult,
  apiContractBytes?: Uint8Array,
): readonly MetaFailure[] {
  const pairs = pairedSidecars(loaded);
  return sortFailures([
    ...pairingFailures(cfg, loaded),
    ...claimIdFailures(cfg, pairs),
    ...decisionHashFailures(cfg, pairs),
    ...supersessionFailures(loaded, pairs),
    ...checkFileFailures(cfg, loaded, pairs, apiContractBytes),
    ...specTagFailures(cfg, pairs),
  ]);
}
