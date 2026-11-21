import { buildModel } from "./build-model.js";
import type { Violation } from "./check-api.js";
import { runClaimCheck } from "./check-run.js";
import { loadConfig } from "./config.js";
import { loadProject } from "./load.js";
import { runMetaChecks } from "./meta.js";
import type { RepoModel } from "./model.js";
import { formatReport } from "./report.js";
import { CHECK_STATUS, CLAIM_REASON_STATUS, type Claim, type ClaimOutcome, type ClaimReasonStatus, type ProjectConfig } from "./types.js";

/** Exit codes for `runCheck`. Fatal means the project could not be read. */
const EXIT_CODE = {
  PASS: 0,
  FAIL: 1,
  FATAL: 2,
} as const;

type ClaimRunContext = {
  readonly cfg: ProjectConfig;
  readonly model: RepoModel;
  readonly adrNumber: string;
  readonly metaFailed: boolean;
};

type CheckCommandResult = { code: number; text: string };

function fatal(text: string): CheckCommandResult {
  return { code: EXIT_CODE.FATAL, text: `${text}\n` };
}

function outcomeWithReason(
  id: string,
  status: ClaimReasonStatus,
  reason: string | undefined,
  field: string,
): ClaimOutcome {
  if (reason === undefined) throw new Error(`claim ${id} is missing ${field}`);
  return { id, status, reason };
}

function violationOutcome(id: string, violations: readonly Violation[]): ClaimOutcome {
  const first = violations[0];
  if (first === undefined) {
    return { id, status: CHECK_STATUS.VIOLATION, message: CHECK_STATUS.VIOLATION };
  }
  const rest = violations.slice(1).map((item) => item.message);
  const message = rest.length === 0 ? first.message : `${first.message}; ${rest.join("; ")}`;
  return {
    id,
    status: CHECK_STATUS.VIOLATION,
    message,
    ...(first.file !== undefined ? { file: first.file } : {}),
    ...(first.line !== undefined ? { line: first.line } : {}),
  };
}

function automatedOutcome(claim: Claim, ctx: ClaimRunContext): ClaimOutcome {
  if (claim.spec === true) {
    return { id: claim.id, status: CHECK_STATUS.SPEC };
  }
  if (ctx.metaFailed) {
    return { id: claim.id, status: CLAIM_REASON_STATUS.NONE, reason: "not evaluated: meta-check failure" };
  }
  const exportName = claim.check;
  if (exportName === undefined) throw new Error(`claim ${claim.id} is missing check`);
  const result = runClaimCheck({
    cfg: ctx.cfg,
    model: ctx.model,
    adrNumber: ctx.adrNumber,
    exportName,
  });
  switch (result.status) {
    case CHECK_STATUS.PASS:
      return { id: claim.id, status: CHECK_STATUS.PASS };
    case CHECK_STATUS.ERROR:
      return { id: claim.id, status: CHECK_STATUS.VIOLATION, message: result.message };
    case CHECK_STATUS.VIOLATION:
      return violationOutcome(claim.id, result.violations);
  }
}

function claimOutcome(claim: Claim, ctx: ClaimRunContext): ClaimOutcome {
  switch (claim.status) {
    case CLAIM_REASON_STATUS.LLM:
    case CLAIM_REASON_STATUS.MANUAL:
    case CLAIM_REASON_STATUS.NONE:
      return outcomeWithReason(claim.id, claim.status, claim.reason, "reason");
    case CLAIM_REASON_STATUS.SUPERSEDED:
      return outcomeWithReason(claim.id, claim.status, claim.supersededBy, "supersededBy");
    case "automated":
      return automatedOutcome(claim, ctx);
  }
}

/**
 * Loads a project, runs the meta-checks and claim checks, and formats the report.
 *
 * @param root - Project directory. Configuration is read from this directory.
 * @returns Exit code and report text. `2` means the project could not be read. `1` means a meta-check failed or a claim is a violation. `0` means neither happened.
 */
export async function runCheck(root: string): Promise<CheckCommandResult> {
  let cfg: ProjectConfig;
  try {
    cfg = loadConfig(root);
  } catch (err) {
    return fatal(String(err));
  }
  const loaded = loadProject(cfg);
  if (loaded.readError !== undefined) return fatal(loaded.readError);
  const metaFailures = [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
  const built = buildModel(cfg);
  if (!built.ok) return fatal(built.error);
  const claims = loaded.sidecars.flatMap((sidecar) =>
    sidecar.claims.map((claim) =>
      claimOutcome(claim, {
        cfg,
        model: built.model,
        adrNumber: sidecar.adr,
        metaFailed: metaFailures.length > 0,
      }),
    ),
  );
  const code =
    metaFailures.length > 0 || claims.some((claim) => claim.status === CHECK_STATUS.VIOLATION)
      ? EXIT_CODE.FAIL
      : EXIT_CODE.PASS;
  return { code, text: formatReport({ metaFailures, claims }) };
}
