import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { runCheck } from "./check-cmd.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "madr-heading");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("portability", () => {
  it("passes check when decisionHeading is Decision Outcome", async () => {
    const cfg = loadConfig(root);
    expect(cfg.decisionHeading).toBe("Decision Outcome");
    const md = readFileSync(join(root, "docs/adrs/001-example.md"), "utf8");
    expect(md).toContain("## Decision Outcome\n");
    expect(md).not.toMatch(/^## Decision\s*$/m);
    const { code } = await runCheck(root);
    expect(code).toBe(0);
  });

  it("does not import @sw3d packages", () => {
    const src = join(dirname(fileURLToPath(import.meta.url)));
    for (const file of walk(src)) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/from\s+["']@sw3d\//);
    }
  });
});
