export type ClaimStatus = "automated" | "llm" | "manual" | "none" | "superseded";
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

export type ClaimOutcome =
  | { readonly id: string; readonly status: "pass" }
  | { readonly id: string; readonly status: "violation"; readonly message: string; readonly file?: string; readonly line?: number }
  | { readonly id: string; readonly status: "spec" }
  | { readonly id: string; readonly status: "llm" | "manual" | "none" | "superseded"; readonly reason: string };

export interface MetaFailure {
  readonly rule: number;
  readonly message: string;
  readonly adr?: string;
  readonly file?: string;
}

export interface Report {
  readonly metaFailures: readonly MetaFailure[];
  readonly claims: readonly ClaimOutcome[];
}
