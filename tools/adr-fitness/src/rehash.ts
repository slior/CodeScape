import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { loadConfig } from "./config.js";
import { decisionHash, extractDecisionSection } from "./decision.js";
import { ADR_MARKDOWN_SUFFIX, SIDECAR_SUFFIX, loadProject, type LoadResult } from "./load.js";
import { relativePosix } from "./paths.js";
import type { Claim, Sidecar } from "./types.js";

function mdPathForSidecar(sidecarPath: string): string {
  return sidecarPath.slice(0, -SIDECAR_SUFFIX.length) + ADR_MARKDOWN_SUFFIX;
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

function sidecarDocument(
  sidecar: Sidecar,
  hash: string,
  checksHash: string | undefined,
): Record<string, unknown> {
  const doc: Record<string, unknown> = {
    adr: sidecar.adr,
    decisionHash: hash,
  };
  if (checksHash !== undefined) {
    doc.checksHash = checksHash;
  }
  doc.claims = sidecar.claims.map(claimDocument);
  return doc;
}

function writeSidecar(
  path: string,
  sidecar: Sidecar,
  hash: string,
  checksHash: string | undefined,
): void {
  const body = stringify(sidecarDocument(sidecar, hash, checksHash));
  writeFileSync(path, body.endsWith("\n") ? body : `${body}\n`, "utf8");
}

function shippedApiContractBytes(): Uint8Array {
  return new Uint8Array(readFileSync(new URL("./api-contract.json", import.meta.url)));
}

function checkFileFor(checksDir: string, adrNumber: string): string {
  return join(checksDir, `${adrNumber}.ts`);
}

function resolveChecksHash(
  checksDir: string,
  adrNumber: string,
  contract: Uint8Array,
):
  | { readonly ok: true; readonly checksHash: string | undefined }
  | { readonly ok: false; readonly message: string } {
  const checkFile = checkFileFor(checksDir, adrNumber);
  if (!existsSync(checkFile)) return { ok: true, checksHash: undefined };
  const closure = resolveCheckClosure(checksDir, checkFile);
  if (!closure.ok) return { ok: false, message: closure.message };
  return { ok: true, checksHash: computeChecksHash(contract, checksDir, closure.files) };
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

  const contract = shippedApiContractBytes();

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
    const resolved = resolveChecksHash(cfg.checksDir, sidecar.adr, contract);
    if (!resolved.ok) {
      writeSidecar(sidecar.path, sidecar, hash, sidecar.checksHash);
      return { code: 1, text: `${resolved.message}\n` };
    }
    writeSidecar(sidecar.path, sidecar, hash, resolved.checksHash);
  }

  return { code: 0, text: "" };
}
