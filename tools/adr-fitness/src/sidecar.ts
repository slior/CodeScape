import { parse } from "yaml";
import type { Claim, ClaimKind, ClaimStatus, Sidecar } from "./types.js";

const HASH = /^sha256:[0-9a-f]{64}$/;
const ROOT_KEYS = new Set(["adr", "decisionHash", "checksHash", "claims"]);
const CLAIM_KEYS = new Set([
  "id",
  "statement",
  "kind",
  "status",
  "reason",
  "check",
  "spec",
  "supersededBy",
]);
const KINDS = new Set<ClaimKind>([
  "structure",
  "config",
  "output",
  "cli",
  "judgment",
]);
const STATUSES = new Set<ClaimStatus>([
  "automated",
  "llm",
  "manual",
  "none",
  "superseded",
]);

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

function requireObject(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail(path, "expected object");
  }
  return value as Record<string, unknown>;
}

function rejectUnknown(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  path: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      fail(path, `unknown field: ${key}`);
    }
  }
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail(path, "required non-empty string");
  }
  return value;
}

function requireEnum<T extends string>(
  value: unknown,
  path: string,
  allowed: Set<T>,
): T {
  if (typeof value !== "string" || !allowed.has(value as T)) {
    fail(path, "invalid value");
  }
  return value as T;
}

function requireHash(value: unknown, path: string): string {
  const s = requireString(value, path);
  if (!HASH.test(s)) {
    fail(path, "invalid hash shape");
  }
  return s;
}

function hasKey(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function forbidCheckSpec(obj: Record<string, unknown>, path: string): void {
  if (hasKey(obj, "check")) {
    fail(`${path}.check`, "not allowed for this status");
  }
  if (hasKey(obj, "spec")) {
    fail(`${path}.spec`, "not allowed for this status");
  }
}

function validateClaim(raw: unknown, index: number): Claim {
  const path = `claims[${index}]`;
  const obj = requireObject(raw, path);
  rejectUnknown(obj, CLAIM_KEYS, path);

  const id = requireString(obj.id, `${path}.id`);
  const statement = requireString(obj.statement, `${path}.statement`);
  const kind = requireEnum(obj.kind, `${path}.kind`, KINDS);
  const status = requireEnum(obj.status, `${path}.status`, STATUSES);

  let reason: string | undefined;
  let check: string | undefined;
  let spec: true | undefined;
  let supersededBy: string | undefined;

  if (status === "automated") {
    const hasCheck = hasKey(obj, "check");
    const hasSpec = hasKey(obj, "spec");
    if (hasCheck === hasSpec) {
      fail(path, "automated requires exactly one of check or spec");
    }
    if (hasCheck) {
      check = requireString(obj.check, `${path}.check`);
    } else {
      if (obj.spec !== true) {
        fail(`${path}.spec`, "must be true");
      }
      spec = true;
    }
  } else if (status === "superseded") {
    forbidCheckSpec(obj, path);
    supersededBy = requireString(
      obj.supersededBy,
      `${path}.supersededBy`,
    );
  } else {
    forbidCheckSpec(obj, path);
    reason = requireString(obj.reason, `${path}.reason`);
  }

  const claim: Claim = {
    id,
    statement,
    kind,
    status,
    ...(reason !== undefined ? { reason } : {}),
    ...(check !== undefined ? { check } : {}),
    ...(spec !== undefined ? { spec } : {}),
    ...(supersededBy !== undefined ? { supersededBy } : {}),
  };
  return Object.freeze(claim);
}

export function parseSidecar(path: string, text: string): Sidecar {
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (err) {
    throw new Error(`invalid yaml: ${String(err)}`);
  }

  const root = requireObject(parsed, "root");
  rejectUnknown(root, ROOT_KEYS, "root");

  const adr = requireString(root.adr, "adr");
  const decisionHash = requireHash(root.decisionHash, "decisionHash");
  let checksHash: string | undefined;
  if (hasKey(root, "checksHash")) {
    checksHash = requireHash(root.checksHash, "checksHash");
  }

  if (!Array.isArray(root.claims) || root.claims.length === 0) {
    fail("claims", "required non-empty array");
  }

  const claims = root.claims.map((item, i) => validateClaim(item, i));
  const frozenClaims = Object.freeze(claims);

  const sidecar: Sidecar = {
    adr,
    decisionHash,
    claims: frozenClaims,
    path,
    ...(checksHash !== undefined ? { checksHash } : {}),
  };
  return Object.freeze(sidecar);
}
