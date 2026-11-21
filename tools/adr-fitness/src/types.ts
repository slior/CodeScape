/**
 * Statuses copied onto a claim outcome together with a reason.
 */
export const CLAIM_REASON_STATUS = {
  LLM: "llm",
  MANUAL: "manual",
  NONE: "none",
  SUPERSEDED: "superseded",
} as const;

/**
 * A claim status that is reported with a reason.
 */
export type ClaimReasonStatus = (typeof CLAIM_REASON_STATUS)[keyof typeof CLAIM_REASON_STATUS];

export type ClaimStatus = "automated" | ClaimReasonStatus;
export type ClaimKind = "structure" | "config" | "output" | "cli" | "judgment";

export interface Claim {
  readonly id: string;
  readonly statement: string;
  readonly kind: ClaimKind;
  readonly status: ClaimStatus;
  readonly reason?: string;
  readonly check?: string;
  readonly spec?: true;
  readonly supersededBy?: string;
}

export interface Sidecar {
  readonly adr: string;
  readonly decisionHash: string;
  readonly checksHash?: string;
  readonly claims: readonly Claim[];
  readonly path: string;
}

export interface AdrFile {
  readonly number: string;
  readonly path: string;
  readonly text: string;
}

export interface ProjectConfig {
  readonly root: string;
  readonly adrDir: string;
  readonly adrPattern: RegExp;
  readonly decisionHeading: string;
  readonly checksDir: string;
  readonly sources: readonly string[];
  readonly configFiles: readonly string[];
  readonly testGlobs: readonly string[];
  readonly checkTimeoutMs: number;
  readonly testFunctions: readonly string[];
}

/**
 * Status of a claim check, and of the claim outcome when the same word is reported.
 *
 * `pass` and `violation` are both a check result and a claim outcome.
 * `error` is a check result only. The claim is then reported as a violation.
 * `spec` is a claim outcome only, for an automated claim with `spec: true`. The check is not run.
 * `violation` is also the message when a check reports a violation with no entries.
 */
export const CHECK_STATUS = {
  PASS: "pass",
  VIOLATION: "violation",
  ERROR: "error",
  SPEC: "spec",
} as const;

export type ClaimOutcome =
  | { readonly id: string; readonly status: typeof CHECK_STATUS.PASS }
  | {
      readonly id: string;
      readonly status: typeof CHECK_STATUS.VIOLATION;
      readonly message: string;
      readonly file?: string;
      readonly line?: number;
    }
  | { readonly id: string; readonly status: typeof CHECK_STATUS.SPEC }
  | { readonly id: string; readonly status: ClaimReasonStatus; readonly reason: string };

/**
 * Meta-check rule numbers.
 * Rule 2 is reported on load errors. The others come from `runMetaChecks`.
 */
export const META_RULE = {
  PAIRING: 1,
  SIDECAR_PARSE: 2,
  CLAIM_ID: 3,
  DECISION_HASH: 4,
  CHECKS_HASH: 5,
  CHECK_EXPORT: 6,
  SPEC_TAG: 7,
  SUPERSESSION: 8,
} as const;

/**
 * A meta-check rule number.
 * `1` pairs each ADR with a sidecar. `2` is a sidecar parse or `adr` mismatch.
 * `3` is claim ids. `4` is the decision hash. `5` is the checks hash and closure.
 * `6` is exported check functions. `7` is spec tags. `8` is supersession links.
 */
export type MetaRule = (typeof META_RULE)[keyof typeof META_RULE];

export interface MetaFailure {
  readonly rule: MetaRule;
  readonly message: string;
  readonly adr?: string;
  readonly file?: string;
}

export interface Report {
  readonly metaFailures: readonly MetaFailure[];
  readonly claims: readonly ClaimOutcome[];
}
