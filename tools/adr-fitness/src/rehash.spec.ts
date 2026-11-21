import { cpSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck } from "./check-cmd.js";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { loadConfig } from "./config.js";
import { runRehash } from "./rehash.js";
import { parseSidecar } from "./sidecar.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const CONTRACT = new Uint8Array(readFileSync(new URL("./api-contract.json", import.meta.url)));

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

  it("writes checksHash from the check closure so check passes meta 5", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-checks-"));
    cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    const stale = readFileSync(sidecarPath, "utf8").replace(
      /checksHash: "sha256:[0-9a-f]{64}"/,
      `checksHash: "sha256:${"0".repeat(64)}"`,
    );
    writeFileSync(sidecarPath, stale);

    expect(runRehash(root).code).toBe(0);

    const cfg = loadConfig(root);
    const parsed = parseSidecar(sidecarPath, readFileSync(sidecarPath, "utf8"));
    const closure = resolveCheckClosure(cfg.checksDir, join(cfg.checksDir, "001.ts"));
    expect(closure.ok).toBe(true);
    if (!closure.ok) throw new Error(closure.message);
    expect(parsed.checksHash).toBe(computeChecksHash(CONTRACT, cfg.checksDir, closure.files));

    const { code, text } = await runCheck(root);
    expect(code).toBe(0);
    expect(text).not.toMatch(/^5 /m);
  });

  it("omits checksHash when the only check file is 001.tsx", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-tsx-"));
    cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
    const checksDir = join(root, "docs/adrs/checks");
    writeFileSync(
      join(checksDir, "001.tsx"),
      readFileSync(join(checksDir, "001.ts"), "utf8"),
    );
    unlinkSync(join(checksDir, "001.ts"));

    expect(runRehash(root).code).toBe(0);
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    const body = readFileSync(sidecarPath, "utf8");
    expect(body).not.toMatch(/checksHash/);
    expect(parseSidecar(sidecarPath, body).checksHash).toBeUndefined();
  });

  it("omits checksHash when there is no check file", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-omit-"));
    cpSync(join(fixtures, "ok-manual"), root, { recursive: true });
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    const withHash = readFileSync(sidecarPath, "utf8").replace(
      'adr: "001"\n',
      `adr: "001"\nchecksHash: "sha256:${"a".repeat(64)}"\n`,
    );
    writeFileSync(sidecarPath, withHash);

    expect(runRehash(root).code).toBe(0);
    const body = readFileSync(sidecarPath, "utf8");
    expect(body).not.toMatch(/checksHash/);
    expect(parseSidecar(sidecarPath, body).checksHash).toBeUndefined();
  });

  it("keeps checksHash and exits 1 when the check closure fails", () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-rehash-closure-"));
    cpSync(join(fixtures, "checks-forbidden-import"), root, { recursive: true });
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    const previous = parseSidecar(sidecarPath, readFileSync(sidecarPath, "utf8")).checksHash;
    expect(previous).toBe(
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );

    const { code, text } = runRehash(root);
    expect(code).toBe(1);
    expect(text).toMatch(/unsupported import "node:fs"/);

    const parsed = parseSidecar(sidecarPath, readFileSync(sidecarPath, "utf8"));
    expect(parsed.checksHash).toBe(previous);
  });
});
