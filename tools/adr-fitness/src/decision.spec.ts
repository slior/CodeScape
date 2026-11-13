import { decisionHash, extractDecisionSection, normalizeWhitespace } from "./decision.js";

describe("extractDecisionSection", () => {
  const md = `# Title

## Status

Accepted.

## Decision

Use six packages.

- model
- analyze

## Consequences

Hard to change.
`;

  it("returns the Decision body including lists", () => {
    expect(extractDecisionSection(md, "Decision")).toBe(
      "Use six packages.\n\n- model\n- analyze\n",
    );
  });

  it("stops at a heading of the same level", () => {
    const body = extractDecisionSection(md, "Decision");
    expect(body).not.toMatch(/Consequences/);
  });

  it("finds a MADR Decision Outcome heading", () => {
    const madr = `## Decision Outcome\n\nWe chose X.\n\n## Consequences\n\nY.\n`;
    expect(extractDecisionSection(madr, "Decision Outcome")).toBe("We chose X.\n");
  });

  it("returns null when the heading is missing", () => {
    expect(extractDecisionSection("# Hi\n", "Decision")).toBeNull();
  });
});

describe("decisionHash", () => {
  it("is stable under whitespace changes", () => {
    const a = "## Decision\n\nHello   world\n\n";
    const b = "## Decision\nHello world\n";
    expect(decisionHash(a, "Decision")).toBe(decisionHash(b, "Decision"));
    expect(decisionHash(a, "Decision")).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("changes when the decision text changes", () => {
    const a = "## Decision\n\nOne\n";
    const b = "## Decision\n\nTwo\n";
    expect(decisionHash(a, "Decision")).not.toBe(decisionHash(b, "Decision"));
  });
});

describe("normalizeWhitespace", () => {
  it("collapses runs and trims", () => {
    expect(normalizeWhitespace("  a \n\t b  ")).toBe("a b");
  });
});
