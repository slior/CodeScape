import { parseSidecar } from "./sidecar.js";

const valid = `
adr: "001"
decisionHash: "sha256:${"a".repeat(64)}"
claims:
  - id: "001.1"
    statement: "Model imports nothing."
    kind: structure
    status: none
    reason: "Not automated yet."
`;

describe("parseSidecar", () => {
  it("parses a valid sidecar", () => {
    const s = parseSidecar("docs/adrs/001.fitness.yaml", valid);
    expect(s.adr).toBe("001");
    expect(s.claims).toHaveLength(1);
    expect(s.claims[0]?.status).toBe("none");
  });

  it("rejects automated without check or spec", () => {
    const bad = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: automated",
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/check|spec/);
  });

  it("rejects llm without reason", () => {
    const bad = `
adr: "001"
decisionHash: "sha256:${"a".repeat(64)}"
claims:
  - id: "001.1"
    statement: "x"
    kind: judgment
    status: llm
`;
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/reason/);
  });

  it("rejects bad decisionHash shape", () => {
    const bad = valid.replace(/sha256:[a]+/, "nope");
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/decisionHash/);
  });

  it("rejects empty claims", () => {
    const bad = valid.replace(/claims:\n[\s\S]*$/, "claims: []\n");
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/claims/);
  });

  it("rejects automated with both check and spec", () => {
    const bad = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: automated\n    check: someCheck\n    spec: true",
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/check|spec/);
  });

  it("accepts automated with only check", () => {
    const text = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: automated\n    check: someCheck",
    );
    expect(parseSidecar("x.yaml", text).claims[0]?.check).toBe("someCheck");
  });

  it("accepts automated with only spec", () => {
    const text = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: automated\n    spec: true",
    );
    expect(parseSidecar("x.yaml", text).claims[0]?.spec).toBe(true);
  });

  it("rejects manual without reason", () => {
    const bad = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: manual",
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/reason/);
  });

  it("rejects none with check", () => {
    const bad = valid.replace(
      'reason: "Not automated yet."',
      'reason: "Not automated yet."\n    check: someCheck',
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/check|spec/);
  });

  it("rejects llm with spec", () => {
    const bad = `
adr: "001"
decisionHash: "sha256:${"a".repeat(64)}"
claims:
  - id: "001.1"
    statement: "x"
    kind: judgment
    status: llm
    reason: "Later."
    spec: true
`;
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/check|spec/);
  });

  it("rejects superseded without supersededBy", () => {
    const bad = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      "status: superseded",
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/supersededBy/);
  });

  it("rejects superseded with check", () => {
    const bad = valid.replace(
      'status: none\n    reason: "Not automated yet."',
      'status: superseded\n    supersededBy: "002"\n    check: someCheck',
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/check|spec/);
  });

  it("rejects an unknown root field", () => {
    const bad = `extra: 1\n${valid}`;
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/extra/);
  });

  it("rejects an unknown claim field", () => {
    const bad = valid.replace(
      'reason: "Not automated yet."',
      'reason: "Not automated yet."\n    extra: 1',
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/extra/);
  });

  it("rejects a bad checksHash shape", () => {
    const bad = valid.replace(
      'adr: "001"\n',
      'adr: "001"\nchecksHash: "nope"\n',
    );
    expect(() => parseSidecar("x.yaml", bad)).toThrow(/checksHash/);
  });

  it("accepts a well-formed checksHash", () => {
    const text = valid.replace(
      'adr: "001"\n',
      `adr: "001"\nchecksHash: "sha256:${"b".repeat(64)}"\n`,
    );
    expect(parseSidecar("x.yaml", text).checksHash).toBe(
      `sha256:${"b".repeat(64)}`,
    );
  });
});
