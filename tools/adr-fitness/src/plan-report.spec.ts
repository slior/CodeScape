import { buildPlanReport, serializePlanReport } from "./plan-report.js";
import { CHECK_STATUS, META_RULE } from "./types.js";

const EXPECTED = `{
  "planPath": "docs/plans/city.md",
  "blockFound": true,
  "blockErrors": [
    "unclosed fence"
  ],
  "entryErrors": [
    "src/missing.ts: not a file"
  ],
  "metaFailures": [
    {
      "rule": ${META_RULE.SIDECAR_PARSE},
      "message": "decision hash is stale",
      "adr": "001",
      "file": "docs/adrs/001-layout.md"
    },
    {
      "rule": ${META_RULE.DECISION_HASH},
      "message": "checks did not run",
      "file": "docs/adrs/checks/001.ts"
    },
    {
      "rule": ${META_RULE.SPEC_TAG},
      "message": "sidecar missing"
    }
  ],
  "claims": [
    {
      "id": "001.1",
      "status": "pass"
    },
    {
      "id": "001.2",
      "status": "violation",
      "message": "imports node:fs",
      "file": "src/a.ts",
      "line": 12
    },
    {
      "id": "001.3",
      "status": "violation",
      "message": "missing export",
      "file": "src/b.ts"
    },
    {
      "id": "001.4",
      "status": "violation",
      "message": "no location"
    },
    {
      "id": "001.5",
      "status": "not-covered",
      "reason": "spec"
    },
    {
      "id": "001.6",
      "status": "not-covered",
      "reason": "llm"
    },
    {
      "id": "001.7",
      "status": "not-covered",
      "reason": "manual"
    },
    {
      "id": "001.8",
      "status": "not-covered",
      "reason": "none"
    },
    {
      "id": "001.9",
      "status": "not-covered",
      "reason": "superseded"
    },
    {
      "id": "001.10",
      "status": "not-covered",
      "reason": "not-evaluated"
    }
  ],
  "counts": {
    "pass": 1,
    "violation": 3,
    "notCovered": 6,
    "notCoveredBy": {
      "spec": 1,
      "llm": 1,
      "manual": 1,
      "none": 1,
      "superseded": 1,
      "notEvaluated": 1
    }
  }
}
`;

it("serializes a plan report with stable keys and not-covered counts", () => {
  const report = buildPlanReport({
    planPath: "docs/plans/city.md",
    blockFound: true,
    blockErrors: ["unclosed fence"],
    entryErrors: ["src/missing.ts: not a file"],
    metaFailures: [
      { rule: META_RULE.SIDECAR_PARSE, message: "decision hash is stale", adr: "001", file: "docs/adrs/001-layout.md" },
      { rule: META_RULE.DECISION_HASH, message: "checks did not run", file: "docs/adrs/checks/001.ts" },
      { rule: META_RULE.SPEC_TAG, message: "sidecar missing" },
    ],
    claimOutcomes: [
      { id: "001.1", status: CHECK_STATUS.PASS },
      { id: "001.2", status: CHECK_STATUS.VIOLATION, message: "imports node:fs", file: "src/a.ts", line: 12 },
      { id: "001.3", status: CHECK_STATUS.VIOLATION, message: "missing export", file: "src/b.ts" },
      { id: "001.4", status: CHECK_STATUS.VIOLATION, message: "no location" },
      { id: "001.5", status: "not-covered", reason: CHECK_STATUS.SPEC },
      { id: "001.6", status: "not-covered", reason: "llm" },
      { id: "001.7", status: "not-covered", reason: "manual" },
      { id: "001.8", status: "not-covered", reason: "none" },
      { id: "001.9", status: "not-covered", reason: "superseded" },
      { id: "001.10", status: "not-covered", reason: "not-evaluated" },
    ],
  });

  expect(serializePlanReport(report)).toBe(EXPECTED);
});
