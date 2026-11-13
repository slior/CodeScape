import { comparePath } from "./paths.js";
import { compareAdr } from "./meta.js";
import type { ClaimOutcome, Report } from "./types.js";

const SUMMARY = ["pass", "violation", "spec", "llm", "manual", "none", "superseded"] as const;

export function compareClaimId(a: string, b: string): number {
  const left = a.split(".");
  const right = b.split(".");
  const parts = Math.max(left.length, right.length);
  for (let i = 0; i < parts; i++) {
    const ap = left[i];
    const bp = right[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;
    if (/^\d+$/.test(ap) && /^\d+$/.test(bp)) {
      const delta = Number(ap) - Number(bp);
      if (delta !== 0) return delta;
    } else if (ap !== bp) {
      return ap < bp ? -1 : 1;
    }
  }
  return 0;
}

function claimLine(claim: ClaimOutcome): string {
  if (claim.status === "pass" || claim.status === "spec") return `${claim.id} ${claim.status}`;
  if (claim.status === "violation") {
    const where =
      claim.file === undefined
        ? ""
        : claim.line === undefined
          ? `${claim.file} `
          : `${claim.file}:${claim.line} `;
    return `${claim.id} violation ${where}${claim.message}`;
  }
  return `${claim.id} ${claim.status} ${claim.reason}`;
}

export function formatReport(report: Report): string {
  const meta = [...report.metaFailures].sort(
    (a, b) => a.rule - b.rule || compareAdr(a.adr, b.adr) || comparePath(a.message, b.message),
  );
  const claims = [...report.claims].sort((a, b) => compareClaimId(a.id, b.id));
  const counts = { pass: 0, violation: 0, spec: 0, llm: 0, manual: 0, none: 0, superseded: 0 };
  for (const claim of claims) counts[claim.status] += 1;
  const summary = "summary: " + SUMMARY.map((status) => `${status}=${counts[status]}`).join(" ");
  return [...meta.map((failure) => `${failure.rule} ${failure.message}`), ...claims.map(claimLine), summary].join("\n") + "\n";
}
