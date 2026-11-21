import { CLAIM_ID_SEPARATOR, compareMetaFailure } from "./meta.js";
import { CHECK_STATUS, CLAIM_REASON_STATUS, type ClaimOutcome, type Report } from "./types.js";

const SUMMARY = [
  CHECK_STATUS.PASS,
  CHECK_STATUS.VIOLATION,
  CHECK_STATUS.SPEC,
  CLAIM_REASON_STATUS.LLM,
  CLAIM_REASON_STATUS.MANUAL,
  CLAIM_REASON_STATUS.NONE,
  CLAIM_REASON_STATUS.SUPERSEDED,
] as const;

type SummaryStatus = (typeof SUMMARY)[number];

/** Label of the count line appended to a text report. */
export const REPORT_SUMMARY = "summary";

const NUMERIC_CLAIM_PART = /^\d+$/;

/**
 * Orders claim ids by numeric dot-separated parts.
 * A shorter id that matches the longer id's prefix comes first. Non-numeric parts compare as text.
 *
 * @param a - One claim id.
 * @param b - The other claim id.
 * @returns A negative value when `a` comes first, positive when `b` does, or `0` when they match.
 */
export function compareClaimId(a: string, b: string): number {
  const left = a.split(CLAIM_ID_SEPARATOR);
  const right = b.split(CLAIM_ID_SEPARATOR);
  const parts = Math.max(left.length, right.length);
  for (let i = 0; i < parts; i++) {
    const ap = left[i];
    const bp = right[i];
    if (ap === undefined) return -1;
    if (bp === undefined) return 1;
    if (NUMERIC_CLAIM_PART.test(ap) && NUMERIC_CLAIM_PART.test(bp)) {
      const delta = Number(ap) - Number(bp);
      if (delta !== 0) return delta;
    } else if (ap !== bp) {
      return ap < bp ? -1 : 1;
    }
  }
  return 0;
}

function violationLocation(file: string | undefined, line: number | undefined): string {
  if (file === undefined) return "";
  if (line === undefined) return `${file} `;
  return `${file}:${line} `;
}

function claimLine(claim: ClaimOutcome): string {
  if (claim.status === CHECK_STATUS.PASS || claim.status === CHECK_STATUS.SPEC) return `${claim.id} ${claim.status}`;
  if (claim.status === CHECK_STATUS.VIOLATION) {
    const where = violationLocation(claim.file, claim.line);
    return `${claim.id} ${CHECK_STATUS.VIOLATION} ${where}${claim.message}`;
  }
  return `${claim.id} ${claim.status} ${claim.reason}`;
}

function countByStatus(claims: readonly ClaimOutcome[]): Record<SummaryStatus, number> {
  const counts = {} as Record<SummaryStatus, number>;
  for (const status of SUMMARY) counts[status] = 0;
  for (const claim of claims) counts[claim.status] += 1;
  return counts;
}

function summaryLine(counts: Record<SummaryStatus, number>): string {
  const parts = SUMMARY.map((status) => `${status}=${counts[status]}`).join(" ");
  return `${REPORT_SUMMARY}: ${parts}`;
}

/**
 * Renders a check report as text.
 * Meta failures are ordered by rule, ADR number, then message. Claims are ordered by id.
 *
 * @param report - Meta failures and claim outcomes from one run.
 * @returns One line per failure and claim, then a `summary:` line, with a trailing newline.
 */
export function formatReport(report: Report): string {
  const meta = [...report.metaFailures].sort(compareMetaFailure);
  const claims = [...report.claims].sort((a, b) => compareClaimId(a.id, b.id));
  const lines = [...meta.map((failure) => `${failure.rule} ${failure.message}`), ...claims.map(claimLine), summaryLine(countByStatus(claims))];
  return lines.join("\n") + "\n";
}
