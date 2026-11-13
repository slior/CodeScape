import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("applies defaults when the file is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-"));
    const cfg = loadConfig(root);
    expect(cfg.adrDir).toBe(join(root, "docs/adrs"));
    expect(cfg.decisionHeading).toBe("Decision");
    expect(cfg.checksDir).toBe(join(root, "docs/adrs/checks"));
    expect(cfg.sources).toEqual(["**/*.ts", "**/*.tsx"]);
    expect(cfg.configFiles).toEqual(["**/package.json", "**/tsconfig*.json"]);
    expect(cfg.testGlobs).toEqual(["**/*.spec.ts", "**/*.test.ts"]);
    expect(cfg.checkTimeoutMs).toBe(5000);
    expect(cfg.testFunctions).toEqual(["it", "test"]);
    expect(cfg.adrPattern.test("001-six-package-pipeline.md")).toBe(true);
    expect(cfg.adrPattern.exec("001-six-package-pipeline.md")?.[1]).toBe("001");
    expect(cfg.adrPattern.test("index.md")).toBe(false);
  });

  it("overrides fields from adr-fitness.config.json", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-"));
    writeFileSync(
      join(root, "adr-fitness.config.json"),
      JSON.stringify({
        adrDir: "architecture/decisions",
        decisionHeading: "Decision Outcome",
        checkTimeoutMs: 1000,
      }),
    );
    const cfg = loadConfig(root);
    expect(cfg.adrDir).toBe(join(root, "architecture/decisions"));
    expect(cfg.checksDir).toBe(join(root, "architecture/decisions/checks"));
    expect(cfg.decisionHeading).toBe("Decision Outcome");
    expect(cfg.checkTimeoutMs).toBe(1000);
  });

  it("throws on invalid JSON", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-"));
    writeFileSync(join(root, "adr-fitness.config.json"), "{");
    expect(() => loadConfig(root)).toThrow(/adr-fitness\.config\.json/);
  });
});
