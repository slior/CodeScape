import { loadConfig } from "./config.js";
import { loadProject } from "./load.js";
import { runMetaChecks } from "./meta.js";
import { formatReport } from "./report.js";
import type { Claim, ClaimOutcome, ProjectConfig } from "./types.js";

function claimOutcome(claim: Claim): ClaimOutcome {
  switch (claim.status) {
    case "llm":
    case "manual":
    case "none": {
      const reason = claim.reason;
      if (reason === undefined) throw new Error(`claim ${claim.id} is missing reason`);
      return { id: claim.id, status: claim.status, reason };
    }
    case "superseded": {
      const reason = claim.supersededBy;
      if (reason === undefined) throw new Error(`claim ${claim.id} is missing supersededBy`);
      return { id: claim.id, status: "superseded", reason };
    }
    case "automated":
      throw new Error("automated claims require the check runner (Plan 2)");
  }
}

export async function runCheck(root: string): Promise<{ code: number; text: string }> {
  let cfg: ProjectConfig;
  try {
    cfg = loadConfig(root);
  } catch (err) {
    return { code: 2, text: String(err) + "\n" };
  }
  const loaded = loadProject(cfg);
  if (loaded.readError !== undefined) return { code: 2, text: loaded.readError + "\n" };
  if (loaded.sidecars.some((sidecar) => sidecar.claims.some((claim) => claim.status === "automated"))) {
    return { code: 2, text: "automated claims require the check runner (Plan 2)\n" };
  }
  const metaFailures = [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
  const claims = loaded.sidecars.flatMap((sidecar) => sidecar.claims.map(claimOutcome));
  const code = metaFailures.length > 0 ? 1 : 0;
  return { code, text: formatReport({ metaFailures, claims }) };
}
