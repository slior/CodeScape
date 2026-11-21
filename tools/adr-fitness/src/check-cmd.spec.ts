import { cpSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCheck } from "./check-cmd.js";
import { resolveCheckClosure } from "./check-resolve.js";
import { computeChecksHash } from "./checks-hash.js";
import { loadConfig } from "./config.js";
import { parseSidecar } from "./sidecar.js";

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

  it("passes checks-ok with a passing automated claim", async () => {
    const { code, text } = await runCheck(join(fixtures, "checks-ok"));
    expect(code).toBe(0);
    expect(text).not.toMatch(/Plan 2/);
    expect(text).toMatch(/001\.1 pass/);
    expect(text).toMatch(/pass=1/);
  });

  it("fails checks-violation with a claim violation", async () => {
    const { code, text } = await runCheck(join(fixtures, "checks-violation"));
    expect(code).toBe(1);
    expect(text).toMatch(/001\.1 violation/);
    expect(text).toMatch(/node:fs/);
    expect(text).toMatch(/violation=1/);
    expect(text).not.toMatch(/^5 /m);
  });

  it("reports automated spec claims as spec", async () => {
    const { code, text } = await runCheck(join(fixtures, "tags-ok"));
    expect(code).toBe(0);
    expect(text).toMatch(/001\.1 spec/);
    expect(text).toMatch(/spec=1/);
  });

  it("exits 2 when the model fails to parse", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-parse-"));
    cpSync(join(fixtures, "ok-manual"), root, { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src/bad.ts"), "const x = {");
    const { code, text } = await runCheck(root);
    expect(code).toBe(2);
    expect(text).toMatch(/src\/bad\.ts/);
  });

  it("fails invalid-sidecar with rule 2", async () => {
    const { code, text } = await runCheck(join(fixtures, "invalid-sidecar"));
    expect(code).toBe(1);
    expect(text).toMatch(/^2 /m);
  });

  it("does not execute an ADR whose only check file is 001.tsx", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-tsx-"));
    cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
    const checksDir = join(root, "docs/adrs/checks");
    writeFileSync(
      join(checksDir, "001.tsx"),
      [
        'import type { Query, Violation } from "adr-fitness";',
        "export function noFs(query: Query): readonly Violation[] {",
        '  query.modules("src/**");',
        '  throw new Error("tsx-check-executed");',
        "}",
        "",
      ].join("\n"),
    );
    unlinkSync(join(checksDir, "001.ts"));
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    writeFileSync(
      sidecarPath,
      readFileSync(sidecarPath, "utf8").replace(/\nchecksHash: "sha256:[0-9a-f]{64}"/, ""),
    );

    const { text } = await runCheck(root);
    expect(text).not.toMatch(/001\.1 pass/);
    expect(text).not.toMatch(/tsx-check-executed/);
  });

  it("fails a computed require of a helper that was not a static import", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-computed-"));
    cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
    writeFileSync(
      join(root, "docs/adrs/checks/helper.ts"),
      'throw new Error("helper-body-ran");\nexport const n = 1;\n',
    );
    writeFileSync(
      join(root, "docs/adrs/checks/001.ts"),
      [
        'import type { Query, Violation } from "adr-fitness";',
        "export function noFs(query: Query): readonly Violation[] {",
        '  query.modules("src/**");',
        '  const name = "./helper.js";',
        "  require(name);",
        "  return [];",
        "}",
        "",
      ].join("\n"),
    );
    const cfg = loadConfig(root);
    const closure = resolveCheckClosure(cfg.checksDir, join(cfg.checksDir, "001.ts"));
    expect(closure.ok).toBe(true);
    if (!closure.ok) throw new Error(closure.message);
    expect(closure.files.some((file) => file.endsWith("helper.ts"))).toBe(false);
    const contract = new Uint8Array(readFileSync(new URL("./api-contract.json", import.meta.url)));
    const sidecarPath = join(root, "docs/adrs/001-example.fitness.yaml");
    const parsed = parseSidecar(sidecarPath, readFileSync(sidecarPath, "utf8"));
    writeFileSync(
      sidecarPath,
      readFileSync(sidecarPath, "utf8").replace(
        parsed.checksHash ?? "missing",
        computeChecksHash(contract, cfg.checksDir, closure.files),
      ),
    );

    const { code, text } = await runCheck(root);
    expect(code).toBe(1);
    expect(text).not.toMatch(/helper-body-ran/);
    expect(text).toMatch(/001\.1 violation/);
  });

  it("maps unevaluated automated checks to none when meta fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "adr-fitness-meta-"));
    cpSync(join(fixtures, "checks-ok"), root, { recursive: true });
    writeFileSync(
      join(root, "docs/adrs/001-example.fitness.yaml"),
      [
        'adr: "001"',
        'decisionHash: "sha256:0000000000000000000000000000000000000000000000000000000000000000"',
        'checksHash: "sha256:8a4f6d6876357585206dcb26d3bbc144e7580baed17fbf87d5660a4337914126"',
        "claims:",
        '  - id: "001.1"',
        '    statement: "No module under src/** imports node:fs."',
        "    kind: structure",
        "    status: automated",
        "    check: noFs",
        "",
      ].join("\n"),
    );
    const { code, text } = await runCheck(root);
    expect(code).toBe(1);
    expect(text).toMatch(/001\.1 none not evaluated: meta-check failure/);
    expect(text).toMatch(/none=1/);
    expect(text).not.toMatch(/001\.1 violation/);
  });
});
