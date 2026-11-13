import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck } from "./check-cmd.js";
import { runRehash } from "./rehash.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

function noneClaim(id: string): string {
  return `  - id: "${id}"\n    statement: S.\n    kind: structure\n    status: none\n    reason: Later.\n`;
}

function sidecarYaml(adr: string, hash: string, claims: string): string {
  return `adr: "${adr}"\ndecisionHash: "${hash}"\nclaims:\n${claims}\n`;
}

describe("runRehash", () => {
  it("refreshes stale decision hashes so check passes", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-"));
    cpSync(join(fixtures, "stale-decision-hash"), root, { recursive: true });
    expect(runRehash(root).code).toBe(0);
    const { code } = await runCheck(root);
    expect(code).toBe(0);
  });

  it("returns code 1 when the decision section is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-"));
    mkdirSync(join(root, "docs/adrs"), { recursive: true });
    writeFileSync(join(root, "adr-fitness.config.json"), "{\"adrDir\":\"docs/adrs\"}\n");
    writeFileSync(join(root, "docs/adrs/001-example.md"), "# T\n\nNo decision heading.\n");
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      sidecarYaml(
        "001",
        "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        noneClaim("001.1"),
      ),
    );
    const { code, text } = runRehash(root);
    expect(code).toBe(1);
    expect(text).toBe('docs/adrs/001-example.md: no "Decision" section to hash\n');
  });
});
