import { readFileSync } from "node:fs";

export function loadLlmPromptTemplate(): string {
  return readFileSync(new URL("./llm-prompt.md", import.meta.url), "utf8");
}
