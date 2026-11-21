import { formatReport, REPORT_SUMMARY } from "./report.js";
import { CHECK_STATUS, CLAIM_REASON_STATUS, META_RULE } from "./types.js";

it("sorts meta failures and claim ids and prints rehash on a stale hash", () => {
  const text = formatReport({
    metaFailures: [
      { rule: META_RULE.PAIRING, adr: "10", message: "docs/adrs/010-example.md has no sidecar (expected docs/adrs/010-example.fitness.yaml)" },
      { rule: META_RULE.DECISION_HASH, adr: "001", message: "docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash" },
      { rule: META_RULE.PAIRING, adr: "2", message: "docs/adrs/002-example.md has no sidecar (expected docs/adrs/002-example.fitness.yaml)" },
    ],
    claims: [
      { id: "001.10", status: CLAIM_REASON_STATUS.NONE, reason: "Later." },
      { id: "001.2", status: CLAIM_REASON_STATUS.MANUAL, reason: "A person checks it." },
    ],
  });
  expect(text).toBe(
    [
      `${META_RULE.PAIRING} docs/adrs/002-example.md has no sidecar (expected docs/adrs/002-example.fitness.yaml)`,
      `${META_RULE.PAIRING} docs/adrs/010-example.md has no sidecar (expected docs/adrs/010-example.fitness.yaml)`,
      `${META_RULE.DECISION_HASH} docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash`,
      `001.2 ${CLAIM_REASON_STATUS.MANUAL} A person checks it.`,
      `001.10 ${CLAIM_REASON_STATUS.NONE} Later.`,
      `${REPORT_SUMMARY}: ${CHECK_STATUS.PASS}=0 ${CHECK_STATUS.VIOLATION}=0 ${CHECK_STATUS.SPEC}=0 ${CLAIM_REASON_STATUS.LLM}=0 ${CLAIM_REASON_STATUS.MANUAL}=1 ${CLAIM_REASON_STATUS.NONE}=1 ${CLAIM_REASON_STATUS.SUPERSEDED}=0`,
      "",
    ].join("\n"),
  );
});
