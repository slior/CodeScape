import { CHECK_STATUS, type ClaimReasonStatus, type Report } from "./types.js";

export type PlanClaimOutcome =
  | {
      readonly id: string;
      readonly status: typeof CHECK_STATUS.PASS;
    }
  | {
      readonly id: string;
      readonly status: typeof CHECK_STATUS.VIOLATION;
      readonly message: string;
      readonly file?: string;
      readonly line?: number;
    }
  | {
      readonly id: string;
      readonly status: "not-covered";
      readonly reason: typeof CHECK_STATUS.SPEC | ClaimReasonStatus | "not-evaluated";
    };

export interface PlanJsonReport {
  readonly planPath: string;
  readonly blockFound: boolean;
  readonly blockErrors: readonly string[];
  readonly entryErrors: readonly string[];
  readonly metaFailures: Report["metaFailures"];
  readonly claims: readonly PlanClaimOutcome[];
  readonly counts: {
    readonly pass: number;
    readonly violation: number;
    readonly notCovered: number;
    readonly notCoveredBy: {
      readonly spec: number;
      readonly llm: number;
      readonly manual: number;
      readonly none: number;
      readonly superseded: number;
      readonly notEvaluated: number;
    };
  };
}

type NotCoveredBy = PlanJsonReport["counts"]["notCoveredBy"];
type NotCoveredReason = Extract<PlanClaimOutcome, { readonly status: "not-covered" }>["reason"];

const NOT_COVERED_FIELD: Record<NotCoveredReason, keyof NotCoveredBy> = {
  [CHECK_STATUS.SPEC]: "spec",
  llm: "llm",
  manual: "manual",
  none: "none",
  superseded: "superseded",
  "not-evaluated": "notEvaluated",
};

function countClaims(claims: readonly PlanClaimOutcome[]): PlanJsonReport["counts"] {
  const notCoveredBy = {
    spec: 0,
    llm: 0,
    manual: 0,
    none: 0,
    superseded: 0,
    notEvaluated: 0,
  };
  let pass = 0;
  let violation = 0;
  for (const claim of claims) {
    if (claim.status === CHECK_STATUS.PASS) {
      pass += 1;
      continue;
    }
    if (claim.status === CHECK_STATUS.VIOLATION) {
      violation += 1;
      continue;
    }
    notCoveredBy[NOT_COVERED_FIELD[claim.reason]] += 1;
  }
  const notCovered =
    notCoveredBy.spec +
    notCoveredBy.llm +
    notCoveredBy.manual +
    notCoveredBy.none +
    notCoveredBy.superseded +
    notCoveredBy.notEvaluated;
  return { pass, violation, notCovered, notCoveredBy };
}

export function buildPlanReport(input: {
  planPath: string;
  blockFound: boolean;
  blockErrors: readonly string[];
  entryErrors: readonly string[];
  metaFailures: Report["metaFailures"];
  claimOutcomes: readonly PlanClaimOutcome[];
}): PlanJsonReport {
  return {
    planPath: input.planPath,
    blockFound: input.blockFound,
    blockErrors: input.blockErrors,
    entryErrors: input.entryErrors,
    metaFailures: input.metaFailures,
    claims: input.claimOutcomes,
    counts: countClaims(input.claimOutcomes),
  };
}

function withOptional(record: Record<string, unknown>, key: string, value: string | number | undefined): void {
  if (value !== undefined) record[key] = value;
}

function serializeMeta(failure: Report["metaFailures"][number]): Record<string, unknown> {
  const out: Record<string, unknown> = { rule: failure.rule, message: failure.message };
  withOptional(out, "adr", failure.adr);
  withOptional(out, "file", failure.file);
  return out;
}

function serializeClaim(claim: PlanClaimOutcome): Record<string, unknown> {
  if (claim.status === CHECK_STATUS.PASS) return { id: claim.id, status: CHECK_STATUS.PASS };
  if (claim.status === CHECK_STATUS.VIOLATION) {
    const out: Record<string, unknown> = {
      id: claim.id,
      status: CHECK_STATUS.VIOLATION,
      message: claim.message,
    };
    withOptional(out, "file", claim.file);
    withOptional(out, "line", claim.line);
    return out;
  }
  return { id: claim.id, status: "not-covered", reason: claim.reason };
}

/** Canonical JSON: 2-space indent, trailing newline, stable key order. */
export function serializePlanReport(report: PlanJsonReport): string {
  const payload = {
    planPath: report.planPath,
    blockFound: report.blockFound,
    blockErrors: report.blockErrors,
    entryErrors: report.entryErrors,
    metaFailures: report.metaFailures.map(serializeMeta),
    claims: report.claims.map(serializeClaim),
    counts: {
      pass: report.counts.pass,
      violation: report.counts.violation,
      notCovered: report.counts.notCovered,
      notCoveredBy: {
        spec: report.counts.notCoveredBy.spec,
        llm: report.counts.notCoveredBy.llm,
        manual: report.counts.notCoveredBy.manual,
        none: report.counts.notCoveredBy.none,
        superseded: report.counts.notCoveredBy.superseded,
        notEvaluated: report.counts.notCoveredBy.notEvaluated,
      },
    },
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}
