import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runCheck } from "./check-cmd.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

describe("runCheck", () => {
  it("passes ok-manual with none=1 in summary", async () => {
    const root = join(fixtures, "ok-manual");
    const { code, text } = await runCheck(root);
    expect(code).toBe(0);
    expect(text).toMatch(/none=1/);
  });

  it("fails missing-sidecar with exit 1", async () => {
    const root = join(fixtures, "missing-sidecar");
    const { code } = await runCheck(root);
    expect(code).toBe(1);
  });

  it("exits 2 when adrDir is missing", async () => {
    const bare = mkdtempSync(join(tmpdir(), "adr-fitness-check-"));
    writeFileSync(join(bare, "adr-fitness.config.json"), "{}\n");
    const { code, text } = await runCheck(bare);
    expect(code).toBe(2);
    expect(text).toMatch(/cannot read/);
  });
});
