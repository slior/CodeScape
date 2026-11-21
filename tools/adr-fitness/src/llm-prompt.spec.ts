import { loadLlmPromptTemplate } from "./llm-prompt.js";

describe("loadLlmPromptTemplate", () => {
  const text = loadLlmPromptTemplate();

  it("names the three inputs", () => {
    expect(text).toContain("plan markdown");
    expect(text).toContain("JSON report from `adr-fitness plan`");
    expect(text).toContain("For each `not-covered` claim: id, statement, and the ADR Decision section");
  });

  it("names the two outputs", () => {
    expect(text).toContain(
      "One row per not-covered claim: `conflict` | `consistent` | `not-applicable`, with a quote from the plan and one sentence",
    );
    expect(text).toContain("structural changes the prose implies but the declared block omits");
  });

  it("states that the review is advisory only and does not change exit codes", () => {
    expect(text).toContain("advisory only");
    expect(text).toContain("does not change exit codes");
  });
});
