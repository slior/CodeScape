import { readFileSync } from "node:fs";
import { buildModel } from "./build-model.js";
import { runClaimCheck } from "./check-run.js";
import { loadConfig } from "./config.js";
import { DECLARED_CHANGES_ERROR, parseDeclaredChangesBlock } from "./declared-changes.js";
import { loadProject } from "./load.js";
import { runMetaChecks } from "./meta.js";
import type { RepoModel } from "./model.js";
import { applyDeclaredChanges } from "./overlay.js";
import { relativePosix } from "./paths.js";
import { buildPlanReport, serializePlanReport, type PlanClaimOutcome } from "./plan-report.js";
import { CHECK_STATUS, type Claim, type MetaFailure, type ProjectConfig, type Sidecar } from "./types.js";

function outcomeFor(
  sidecar: Sidecar,
  claim: Claim,
  args:
    | { readonly checksRan: false }
    | { readonly checksRan: true; readonly cfg: ProjectConfig; readonly model: RepoModel },
): PlanClaimOutcome {
  if (claim.spec === true) {
    return { id: claim.id, status: "not-covered", reason: CHECK_STATUS.SPEC };
  }
  if (claim.status === "llm" || claim.status === "manual" || claim.status === "none" || claim.status === "superseded") {
    return { id: claim.id, status: "not-covered", reason: claim.status };
  }
  // status "automated" with a check. claim.check is optional on the type.
  // Meta failure happens before buildModel, so that path has no model and passes checksRan: false.
  if (claim.check === undefined || !args.checksRan) {
    return { id: claim.id, status: "not-covered", reason: "not-evaluated" };
  }
  const result = runClaimCheck({
    cfg: args.cfg,
    model: args.model,
    adrNumber: sidecar.adr,
    exportName: claim.check,
  });
  switch (result.status) {
    case CHECK_STATUS.PASS:
      return { id: claim.id, status: CHECK_STATUS.PASS };
    case CHECK_STATUS.ERROR:
      return { id: claim.id, status: CHECK_STATUS.VIOLATION, message: result.message };
    case CHECK_STATUS.VIOLATION: {
      const first = result.violations[0];
      if (first === undefined) {
        return { id: claim.id, status: CHECK_STATUS.VIOLATION, message: CHECK_STATUS.VIOLATION };
      }
      const rest = result.violations.slice(1).map((item) => item.message);
      const message = rest.length === 0 ? first.message : `${first.message}; ${rest.join("; ")}`;
      return {
        id: claim.id,
        status: CHECK_STATUS.VIOLATION,
        message,
        ...(first.file !== undefined ? { file: first.file } : {}),
        ...(first.line !== undefined ? { line: first.line } : {}),
      };
    }
  }
}

function mapClaims(
  sidecars: readonly Sidecar[],
  args:
    | { readonly checksRan: false }
    | { readonly checksRan: true; readonly cfg: ProjectConfig; readonly model: RepoModel },
): PlanClaimOutcome[] {
  return sidecars.flatMap((sidecar) => sidecar.claims.map((claim) => outcomeFor(sidecar, claim, args)));
}

function blockState(planText: string): { readonly blockFound: boolean; readonly blockErrors: readonly string[] } {
  const parsed = parseDeclaredChangesBlock(planText);
  if (!parsed.ok) {
    return {
      blockFound: parsed.error !== DECLARED_CHANGES_ERROR.MISSING_BLOCK,
      blockErrors: [parsed.error],
    };
  }
  return { blockFound: true, blockErrors: [] };
}

function reportText(input: {
  readonly planPath: string;
  readonly blockFound: boolean;
  readonly blockErrors: readonly string[];
  readonly entryErrors: readonly string[];
  readonly metaFailures: readonly MetaFailure[];
  readonly claimOutcomes: readonly PlanClaimOutcome[];
}): string {
  return serializePlanReport(buildPlanReport(input));
}

export async function runPlan(
  root: string,
  planPathAbs: string,
): Promise<{ code: number; text: string }> {
  let cfg: ProjectConfig;
  try {
    cfg = loadConfig(root);
  } catch (err) {
    return { code: 2, text: String(err) + "\n" };
  }

  const planRelPath = relativePosix(cfg.root, planPathAbs);
  const loaded = loadProject(cfg);
  if (loaded.readError !== undefined) return { code: 2, text: loaded.readError + "\n" };

  let planText: string;
  try {
    planText = readFileSync(planPathAbs, "utf8");
  } catch (err) {
    return { code: 2, text: `cannot read ${planPathAbs}: ${String(err)}\n` };
  }

  const metaFailures = [...loaded.loadErrors, ...runMetaChecks(cfg, loaded)];
  if (metaFailures.length > 0) {
    const block = blockState(planText);
    return {
      code: 1,
      text: reportText({
        planPath: planRelPath,
        blockFound: block.blockFound,
        blockErrors: block.blockErrors,
        entryErrors: [],
        metaFailures,
        claimOutcomes: mapClaims(loaded.sidecars, { checksRan: false }),
      }),
    };
  }

  const built = buildModel(cfg);
  if (!built.ok) return { code: 2, text: built.error + "\n" };

  const parsed = parseDeclaredChangesBlock(planText);
  if (!parsed.ok) {
    return {
      code: 1,
      text: reportText({
        planPath: planRelPath,
        blockFound: parsed.error !== DECLARED_CHANGES_ERROR.MISSING_BLOCK,
        blockErrors: [parsed.error],
        entryErrors: [],
        metaFailures,
        claimOutcomes: mapClaims(loaded.sidecars, { checksRan: false }),
      }),
    };
  }

  const overlay = applyDeclaredChanges(cfg, built.model, parsed.changes, planRelPath);
  const entryErrors = overlay.errors.map((error) => error.message);
  const claimOutcomes = mapClaims(loaded.sidecars, { checksRan: true, cfg, model: overlay.model });
  const code =
    entryErrors.length > 0 || claimOutcomes.some((claim) => claim.status === CHECK_STATUS.VIOLATION) ? 1 : 0;
  return {
    code,
    text: reportText({
      planPath: planRelPath,
      blockFound: true,
      blockErrors: [],
      entryErrors,
      metaFailures,
      claimOutcomes,
    }),
  };
}
