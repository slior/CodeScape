import { writeFileSync } from "node:fs";
import { stringify } from "yaml";
import { loadConfig } from "./config.js";
import { decisionHash, extractDecisionSection } from "./decision.js";
import type { LoadResult } from "./load.js";
import { loadProject } from "./load.js";
import { relativePosix } from "./paths.js";
import type { Claim, Sidecar } from "./types.js";

const SIDECAR_SUFFIX = ".fitness.yaml";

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

function claimDocument(claim: Claim): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    id: claim.id,
    statement: claim.statement,
    kind: claim.kind,
    status: claim.status,
  };
  if (claim.reason !== undefined) doc.reason = claim.reason;
  if (claim.check !== undefined) doc.check = claim.check;
  if (claim.spec !== undefined) doc.spec = claim.spec;
  if (claim.supersededBy !== undefined) doc.supersededBy = claim.supersededBy;
  return doc;
}

function sidecarDocument(sidecar: Sidecar, hash: string): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    adr: sidecar.adr,
    decisionHash: hash,
  };
  if (sidecar.checksHash !== undefined) {
    doc.checksHash = sidecar.checksHash;
  }
  doc.claims = sidecar.claims.map(claimDocument);
  return doc;
}

function writeSidecar(path: string, sidecar: Sidecar, hash: string): void {
  const body = stringify(sidecarDocument(sidecar, hash));
  writeFileSync(path, body.endsWith("\n") ? body : `${body}\n`, "utf8");
}

export function runRehash(root: string): { code: number; text: string } {
  let cfg;
  try {
    cfg = loadConfig(root);
  } catch (err) {
    return { code: 2, text: String(err) + "\n" };
  }
  const loaded = loadProject(cfg);
  if (loaded.readError !== undefined) {
    return { code: 2, text: loaded.readError + "\n" };
  }

  for (const sidecar of loaded.sidecars) {
    const adr = pairedAdrForSidecar(sidecar, loaded);
    if (adr === undefined || sidecar.adr !== adr.number) continue;

    const adrRel = relativePosix(cfg.root, adr.path);
    const section = extractDecisionSection(adr.text, cfg.decisionHeading);
    if (section === null) {
      return {
        code: 1,
        text: `${adrRel}: no "${cfg.decisionHeading}" section to hash\n`,
      };
    }

    const hash = decisionHash(adr.text, cfg.decisionHeading);
    writeSidecar(sidecar.path, sidecar, hash);
  }

  return { code: 0, text: "" };
}
