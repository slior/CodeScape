import { formatReport } from "./report.js";

it("sorts meta failures and claim ids and prints rehash on a stale hash", () => {
  const text = formatReport({
    metaFailures: [
      { rule: 1, adr: "10", message: "docs/adrs/010-example.md has no sidecar (expected docs/adrs/010-example.fitness.yaml)" },
      { rule: 4, adr: "001", message: "docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash" },
      { rule: 1, adr: "2", message: "docs/adrs/002-example.md has no sidecar (expected docs/adrs/002-example.fitness.yaml)" },
    ],
    claims: [
      { id: "001.10", status: "none", reason: "Later." },
      { id: "001.2", status: "manual", reason: "A person checks it." },
    ],
  });
  expect(text).toBe(
    [
      "1 docs/adrs/002-example.md has no sidecar (expected docs/adrs/002-example.fitness.yaml)",
      "1 docs/adrs/010-example.md has no sidecar (expected docs/adrs/010-example.fitness.yaml)",
      "4 docs/adrs/001-example.fitness.yaml: decisionHash is stale; run adr-fitness rehash",
      "001.2 manual A person checks it.",
      "001.10 none Later.",
      "summary: pass=0 violation=0 spec=0 llm=0 manual=1 none=1 superseded=0",
      "",
    ].join("\n"),
  );
});
